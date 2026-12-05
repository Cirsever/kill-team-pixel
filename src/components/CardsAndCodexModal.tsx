import React from 'react';
import type { GameState, PloyCard, TeamRuntimeState } from '../types/game';
import { TABLETOP_CODEX } from '../data/missions';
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
          <span>🏳️ 阵营团策手牌 · PLOYS ({currentTeam.cp} CP)</span>
          <span className="kt-rivet-dot" />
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

        {/* Ploy Cards */}
        <div className="ploy-cards-list">
          {currentTeam.roster.ploys.map((p) => {
            const alreadyActive = currentTeam.activePloys.includes(p.id);
            const canAfford = currentTeam.cp >= p.cpCost && !alreadyActive;
            return (
              <div
                key={p.id}
                className={`ploy-card-item ${alreadyActive ? 'ploy-active' : ''}`}
              >
                <div className="ploy-card-top">
                  <div>
                    <span
                      className={`ploy-type-badge ${
                        p.type === 'strategy' ? 'strat' : 'firefight'
                      }`}
                    >
                      {p.type === 'strategy' ? '战略团策' : '交火团策'}
                    </span>
                    <strong className="ploy-name">{p.name}</strong>
                    <span className="ploy-en">{p.nameEn}</span>
                  </div>
                  <button
                    type="button"
                    className={`ploy-cast-btn ${alreadyActive ? 'active' : ''}`}
                    disabled={!canAfford}
                    onClick={() => onActivatePloy(p)}
                  >
                    {alreadyActive ? '本轮生效中' : `发动 (${p.cpCost} CP)`}
                  </button>
                </div>
                <p className="ploy-desc">{p.description}</p>
                <div className="kt-coach-note">📖 {p.tabletopNote}</div>
              </div>
            );
          })}
        </div>

        <button className="kt-yellow-cta" onClick={onClose}>
          <span>返回战场</span>
        </button>
      </div>
    </div>
  );
};

interface MissionIntelModalProps {
  state: GameState;
  onRevealTacOp: () => void;
  onClose: () => void;
}

export const MissionIntelModal: React.FC<MissionIntelModalProps> = ({
  state,
  onRevealTacOp,
  onClose,
}) => {
  const pTeam = state.player;
  const eTeam = state.enemy;

  const primaryLabel = (c: string) =>
    c === 'crit' ? '主任务 (Crit Op)' : c === 'tac' ? '战术暗牌 (Tac Op)' : '歼灭行动 (Kill Op)';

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
          <span>🗺️ 杀戮区情报 & 21VP 任务卡组</span>
          <span className="kt-rivet-dot" />
        </div>

        {/* 21VP Score Breakdown */}
        <div className="vp-summary-grid">
          <div className="vp-side-card player">
            <div className="vp-side-head">我方 · {pTeam.roster.name}</div>
            <div className="vp-big">{getTotalVp(pTeam)} VP</div>
            <div className="vp-detail-line">
              主任务 {pTeam.score.critVp}/6 · 战术卡 {pTeam.score.tacVp}/6 · 歼灭{' '}
              {pTeam.score.killVp}/6
            </div>
            <div className="vp-secret-line">
              🔒 终局主攻押注：【{primaryLabel(pTeam.primaryOp)}】(结算折半向上取整最高+3VP)
            </div>
          </div>

          <div className="vp-side-card enemy">
            <div className="vp-side-head">敌方 · {eTeam.roster.name}</div>
            <div className="vp-big">{getTotalVp(eTeam)} VP</div>
            <div className="vp-detail-line">
              主任务 {eTeam.score.critVp}/6 · 战术卡 {eTeam.score.tacVp}/6 · 歼灭{' '}
              {eTeam.score.killVp}/6
            </div>
            <div className="vp-secret-line">
              {state.screen === 'gameover'
                ? `🔓 敌方主攻押注：【${primaryLabel(eTeam.primaryOp)}】`
                : '🔒 敌方主攻押注：终局揭晓'}
            </div>
          </div>
        </div>

        {/* Killzone Terrain Card */}
        <div className="ops-card-panel">
          <div className="ops-card-tag">🗺️ 杀戮区地形规则 · {state.killzone.nameEn}</div>
          <h3>{state.killzone.name}</h3>
          <p>{state.killzone.specialRuleSummary}</p>
          <div className="kt-coach-note">📖 {state.killzone.tabletopNote}</div>
        </div>

        {/* Crit Op Card */}
        <div className="ops-card-panel crit-card">
          <div className="ops-card-tag">🚩 共有主题任务卡 · {state.critOp.nameEn}</div>
          <h3>{state.critOp.name}</h3>
          <p>{state.critOp.scoringRule}</p>
          <div className="kt-coach-note">📖 {state.critOp.tabletopNote}</div>
        </div>

        {/* Tac Op Card */}
        <div className="ops-card-panel tac-card">
          <div className="ops-card-head-flex">
            <div>
              <div className="ops-card-tag">
                🃏 我方专属机密战术卡 · {pTeam.tacOp.archetypeName}
              </div>
              <h3>
                {pTeam.tacOp.name} ({pTeam.tacOp.nameEn}) — {pTeam.score.tacVp}/6 VP
              </h3>
            </div>
            {!pTeam.tacOpRevealed ? (
              <button
                type="button"
                className="ploy-cast-btn"
                onClick={onRevealTacOp}
              >
                翻开亮牌
              </button>
            ) : (
              <span className="revealed-pill">已亮明</span>
            )}
          </div>
          <p>
            <strong>亮牌时机：</strong>
            {pTeam.tacOp.revealCondition}
          </p>
          <p>
            <strong>得分规则：</strong>
            {pTeam.tacOp.scoringDesc}
          </p>
        </div>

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
