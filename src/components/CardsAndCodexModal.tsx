import React, { useState } from 'react';
import type {
  GameState,
  PloyCard,
  TeamRuntimeState,
  TeamSide,
} from '../types/game';
import { TABLETOP_CODEX } from '../data/missions';
import { getCombinedPloysForRoster, UNIVERSAL_PLOYS } from '../data/tactics';
import { getTotalVp } from '../engine/gameLogic';

interface PloysModalProps {
  state: GameState;
  onActivatePloy: (ploy: PloyCard) => void;
  onSelectSubOption: (subOptionId: string) => void;
  onClose: () => void;
}

export const PloysModal: React.FC<PloysModalProps> = ({
  state,
  onActivatePloy,
  onSelectSubOption,
  onClose,
}) => {
  const currentTeam: TeamRuntimeState =
    state.mode === 'pvp' && state.activeTurnSide === 'enemy'
      ? state.enemy
      : state.player;

  const allPloys = getCombinedPloysForRoster(currentTeam.roster.ploys);
  const strategyPloys = currentTeam.roster.ploys.filter((p) => p.type === 'strategy');
  const firefightPloys = currentTeam.roster.ploys.filter((p) => p.type === 'firefight');
  const activePloyCards = allPloys.filter((p) =>
    currentTeam.activePloys.includes(p.id)
  );

  const renderPloyCard = (p: PloyCard) => {
    const alreadyActive = currentTeam.activePloys.includes(p.id);
    const isStrat = p.type === 'strategy';
    const canToggleRefund = isStrat && alreadyActive && state.phase === 'strategy';
    const wrongPhase =
      (isStrat && state.phase !== 'strategy') ||
      (!isStrat && state.phase !== 'firefight');
    const canCastNew = !alreadyActive && !wrongPhase && currentTeam.cp >= p.cpCost;
    const btnEnabled = canToggleRefund || canCastNew;

    let btnLabel = `发动 (${p.cpCost} CP)`;
    if (canToggleRefund) {
      btnLabel = `↩ 撤回 (+${p.cpCost} CP)`;
    } else if (alreadyActive) {
      btnLabel = '✅ 本轮生效中';
    } else if (wrongPhase) {
      btnLabel = isStrat ? '仅战略阶段可用' : `交火阶段可用 (${p.cpCost} CP)`;
    } else if (currentTeam.cp < p.cpCost) {
      btnLabel = `CP 不足 (${p.cpCost} CP)`;
    } else {
      btnLabel = `+ 叠加发动 (${p.cpCost} CP)`;
    }

    return (
      <div
        key={p.id}
        className={`ploy-card-item ${alreadyActive ? 'ploy-active' : ''}`}
      >
        <div className="ploy-card-top">
          <div>
            <span
              className={`ploy-type-badge ${
                isStrat ? 'strat' : 'firefight'
              }`}
            >
              {isStrat ? '战略团策' : '交火团策'}
            </span>
            <strong className="ploy-name">{p.name}</strong>
            <span className="ploy-en">{p.nameEn}</span>
          </div>
          <button
            type="button"
            className={`ploy-cast-btn ${alreadyActive ? 'active' : ''}`}
            disabled={!btnEnabled}
            onClick={() => onActivatePloy(p)}
          >
            {btnLabel}
          </button>
        </div>
        <p className="ploy-desc">{p.description}</p>
        <div className="kt-coach-note">📖 {p.tabletopNote}</div>
      </div>
    );
  };

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="阵营团策与教条"
      >
        <button className="kt-modal-close-x" onClick={onClose}>
          ✕
        </button>
        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>🏳️ 阵营团策手牌 · PLOYS (可用 {currentTeam.cp} CP)</span>
          <span className="kt-rivet-dot" />
        </div>

        {/* CP Economy & Multi-Ploy Combo Status Banner */}
        <div className="ploy-cp-economy-bar">
          <div className="ploy-cp-economy-row">
            <span>
              ⚡ 当前持有：<strong>{currentTeam.cp} CP</strong>
            </span>
            <span className="ploy-cp-gain-pill">
              本轮补给：{currentTeam.lastCpGainReason || `+${currentTeam.lastCpGain ?? 1} CP`}
            </span>
          </div>
          <div className="ploy-multi-rule-hint">
            💡 <strong>多团策叠加规则：</strong>同一转折点内只要 CP 充足，可<strong>同时叠加发动多个不同的团策</strong>（同名团策每轮限 1 次；战略阶段点击已选战略团策可撤回并返还 CP）！
          </div>
          <div className="ploy-active-stack-row">
            <span className="ploy-stack-label">
              🔥 本轮已叠加生效 ({activePloyCards.length})：
            </span>
            {activePloyCards.length === 0 ? (
              <span className="ploy-stack-empty">暂未发动团策</span>
            ) : (
              activePloyCards.map((ap) => (
                <span key={ap.id} className="ploy-stack-chip">
                  ✅ {ap.name}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="ploy-faction-box">
          <div className="ploy-faction-title">
            {currentTeam.roster.badgeIcon} {currentTeam.roster.factionRuleTitle}
          </div>
          <p className="ploy-faction-desc">{currentTeam.roster.factionRuleDesc}</p>
        </div>

        {/* Sub-option switcher (Doctrina Imperatives / Chapter Tactics / Sagas) */}
        {currentTeam.roster.subOptions && currentTeam.roster.subOptions.length > 0 && (
          <div className="sub-options-block">
            <div className="sub-options-title">
              ⚙️ {currentTeam.roster.subOptionsTitle}
            </div>
            <div className="sub-options-grid">
              {currentTeam.roster.subOptions.map((opt) => {
                const active = currentTeam.selectedSubOptionId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`sub-opt-btn ${active ? 'active' : ''}`}
                    onClick={() => onSelectSubOption(opt.id)}
                  >
                    <div className="sub-opt-name">
                      {active ? '✅ ' : ''}
                      {opt.name}
                    </div>
                    <div className="sub-opt-desc">{opt.description}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Strategy Ploys Section */}
        <div className="ploy-section-head">
          <span>🏴 战略阶段团策（本轮全局光环 · 战略阶段可多选开关）</span>
          <span className="ploy-phase-pill">
            {state.phase === 'strategy' ? '🟢 当前可多选/撤回' : '🔒 战略阶段已锁定'}
          </span>
        </div>
        <div className="ploy-cards-list">{strategyPloys.map(renderPloyCard)}</div>

        {/* Firefight Ploys Section */}
        <div className="ploy-section-head" style={{ marginTop: 10 }}>
          <span>⚔️ 交火阶段团策（战术即时爆发 · 可在交火或战斗弹窗叠加）</span>
          <span className="ploy-phase-pill">
            {state.phase === 'firefight' ? '🟢 当前可随时叠加' : '⏳ 进入交火后可用'}
          </span>
        </div>
        <div className="ploy-cards-list">{firefightPloys.map(renderPloyCard)}</div>

        {/* Universal Core KT Tactical Ploys Section */}
        <div className="ploy-section-head" style={{ marginTop: 12 }}>
          <span>🛡️ KT 通用核心战术指令（全阵营共享 · 可与阵营团策叠加）</span>
          <span className="ploy-phase-pill">
            {state.phase === 'strategy'
              ? '🟢 可选通用战略指令'
              : state.phase === 'firefight'
              ? '🟢 可选通用交火指令'
              : '⏳ 待进入阶段'}
          </span>
        </div>
        <div className="ploy-cards-list">{UNIVERSAL_PLOYS.map(renderPloyCard)}</div>

        <button className="kt-yellow-cta" onClick={onClose}>
          <span>完成配置 · 返回战场</span>
        </button>
      </div>
    </div>
  );
};

interface MissionIntelModalProps {
  state: GameState;
  onRevealTacOp: (side?: TeamSide) => void;
  onClose: () => void;
}

export const MissionIntelModal: React.FC<MissionIntelModalProps> = ({
  state,
  onRevealTacOp,
  onClose,
}) => {
  const [privatePeekSide, setPrivatePeekSide] = useState<TeamSide | null>(null);
  const pTeam = state.player;
  const eTeam = state.enemy;
  const isPvpActive = state.mode === 'pvp' && state.screen !== 'gameover';

  const primaryLabel = (c: string) =>
    c === 'crit'
      ? '主任务 (Crit Op)'
      : c === 'tac'
      ? '机密战术暗牌 (Tac Op)'
      : '歼灭行动 (Kill Op)';

  const renderTacOpSection = (
    team: TeamRuntimeState,
    side: TeamSide,
    sideTitle: string
  ) => {
    const canSeeSecret =
      team.tacOpRevealed ||
      state.screen === 'gameover' ||
      (state.mode !== 'pvp' && side === 'player') ||
      privatePeekSide === side;

    return (
      <div className="ops-card-panel tac-card" key={side}>
        <div className="ops-card-head-flex">
          <div>
            <div className="ops-card-tag">
              🃏 {sideTitle} ·{' '}
              {canSeeSecret ? team.tacOp.archetypeName : '🔒 暗牌封存中'}
            </div>
            <h3>
              {canSeeSecret
                ? `${team.tacOp.name} (${team.tacOp.nameEn}) — ${team.score.tacVp}/6 VP`
                : `🔒 已封存机密战术卡 — 当前已得 ${team.score.tacVp}/6 VP`}
            </h3>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {isPvpActive && !team.tacOpRevealed && (
              <button
                id={`peek-tacop-${side}-btn`}
                type="button"
                className="cream-rivet-btn subtle"
                onClick={() =>
                  setPrivatePeekSide((cur) => (cur === side ? null : side))
                }
              >
                {privatePeekSide === side
                  ? '🙈 重新遮蔽暗牌'
                  : '👁️ 本方私密查看'}
              </button>
            )}

            {!team.tacOpRevealed ? (
              (state.mode === 'pvp' || side === 'player') && (
                <button
                  id={`reveal-tacop-${side}-btn`}
                  type="button"
                  className="ploy-cast-btn"
                  onClick={() => {
                    setPrivatePeekSide(null);
                    onRevealTacOp(side);
                  }}
                >
                  📢 公开亮牌
                </button>
              )
            ) : (
              <span className="revealed-pill">已公开亮明</span>
            )}
          </div>
        </div>

        {canSeeSecret ? (
          <>
            <p>
              <strong>亮牌时机：</strong>
              {team.tacOp.revealCondition}
            </p>
            <p>
              <strong>得分规则：</strong>
              {team.tacOp.scoringDesc}
            </p>
          </>
        ) : (
          <p style={{ opacity: 0.86 }}>
            🔒 同屏双人防窥保护中：请确认对方指挥官未看屏幕后，点击右上角「👁️ 本方私密查看」核对暗牌得分条件，或满足条件时点击「📢 公开亮牌」。
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="战役情报与主题任务卡"
      >
        <button className="kt-modal-close-x" onClick={onClose}>
          ✕
        </button>
        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>🗺️ 杀戮区情报 &amp; 21VP 任务卡组</span>
          <span className="kt-rivet-dot" />
        </div>

        {/* 21VP Score Breakdown */}
        <div className="vp-summary-grid">
          <div className="vp-side-card player">
            <div className="vp-side-head">
              {state.mode === 'pvp' ? '🔵 1P 蓝方' : '我方'} · {pTeam.roster.name}
            </div>
            <div className="vp-big">{getTotalVp(pTeam)} VP</div>
            <div className="vp-detail-line">
              主任务 {pTeam.score.critVp}/6 · 战术卡 {pTeam.score.tacVp}/6 · 歼灭{' '}
              {pTeam.score.killVp}/6
            </div>
            <div className="vp-secret-line">
              {!isPvpActive || privatePeekSide === 'player'
                ? `🔓 主攻押注：【${primaryLabel(
                    pTeam.primaryOp
                  )}】(最高+3VP)`
                : '🔒 秘密主攻押注：终局收官揭晓（点下方私密查看可核对）'}
            </div>
          </div>

          <div className="vp-side-card enemy">
            <div className="vp-side-head">
              {state.mode === 'pvp' ? '🔴 2P 红方' : '敌方'} · {eTeam.roster.name}
            </div>
            <div className="vp-big">{getTotalVp(eTeam)} VP</div>
            <div className="vp-detail-line">
              主任务 {eTeam.score.critVp}/6 · 战术卡 {eTeam.score.tacVp}/6 · 歼灭{' '}
              {eTeam.score.killVp}/6
            </div>
            <div className="vp-secret-line">
              {state.screen === 'gameover' ||
              (isPvpActive && privatePeekSide === 'enemy')
                ? `🔓 主攻押注：【${primaryLabel(
                    eTeam.primaryOp
                  )}】(最高+3VP)`
                : '🔒 秘密主攻押注：终局收官揭晓'}
            </div>
          </div>
        </div>

        {/* Killzone Terrain Card */}
        <div className="ops-card-panel">
          <div className="ops-card-tag">
            🗺️ 杀戮区地形规则 · {state.killzone.nameEn}
          </div>
          <h3>{state.killzone.name}</h3>
          <p>{state.killzone.specialRuleSummary}</p>
          <div className="kt-coach-note">📖 {state.killzone.tabletopNote}</div>
        </div>

        {/* Crit Op Card */}
        <div className="ops-card-panel crit-card">
          <div className="ops-card-tag">
            🚩 共有主题任务卡 · {state.critOp.nameEn}
          </div>
          <h3>{state.critOp.name}</h3>
          <p>{state.critOp.scoringRule}</p>
          <div className="kt-coach-note">📖 {state.critOp.tabletopNote}</div>
        </div>

        {/* Tac Op Card(s) */}
        {renderTacOpSection(
          pTeam,
          'player',
          state.mode === 'pvp' ? '🔵 1P 蓝方专属机密战术卡' : '我方专属机密战术卡'
        )}
        {state.mode === 'pvp' &&
          renderTacOpSection(eTeam, 'enemy', '🔴 2P 红方专属机密战术卡')}

        <button className="kt-yellow-cta" onClick={onClose}>
          <span>关闭情报面板</span>
        </button>
      </div>
    </div>
  );
};

interface CodexModalProps {
  onClose: () => void;
}

export const CodexModal: React.FC<CodexModalProps> = ({ onClose }) => {
  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="战锤 Kill Team 桌面过渡速通宝典"
      >
        <button className="kt-modal-close-x" onClick={onClose}>
          ✕
        </button>
        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>📖 桌面战锤 KT 规则速通与对照</span>
          <span className="kt-rivet-dot" />
        </div>

        <p className="codex-lead">
          本游戏每一项操作均严格对应现行 <strong>Warhammer 40,000: Kill Team (三版 / Approved Ops)</strong> 桌面机制——熟悉这里的小队专长与走位后，拿起模型与英寸尺即可直接上桌对战！
        </p>

        <div className="codex-entries-list">
          {TABLETOP_CODEX.map((entry, idx) => (
            <div key={idx} className="codex-entry-card">
              <div className="codex-entry-head">
                <span className="codex-badge">{entry.badge}</span>
                <strong>{entry.title}</strong>
              </div>
              <div className="codex-row">
                <span className="codex-tag game">🎮 电子版操作</span>
                <span>{entry.gameRule}</span>
              </div>
              <div className="codex-row">
                <span className="codex-tag table">🎲 实体桌面对照</span>
                <span>{entry.tabletopRule}</span>
              </div>
            </div>
          ))}
        </div>

        <button id="close-codex-btn" className="kt-yellow-cta" onClick={onClose}>
          <span>我已掌握，开始部署！</span>
        </button>
      </div>
    </div>
  );
};
