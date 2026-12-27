import React, { useState } from 'react';
import type {
  GameState,
  PloyCard,
  TeamRuntimeState,
  TeamSide,
} from '../types/game';
import {
  type KtGlossaryEntry,
  stripLeadingEmojiNoise,
} from '../data/ktGlossary';
import { TABLETOP_CODEX } from '../data/missions';
import { getCombinedPloysForRoster, UNIVERSAL_PLOYS } from '../data/tactics';
import { getTotalVp } from '../engine/gameLogic';
import { KtRuleFocusCard, KtTermText } from './KtDatacardSystem';

function stripInlineEmojis(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\uFE0E\uFE0F]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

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
  const [ruleStack, setRuleStack] = useState<KtGlossaryEntry[]>([]);

  const activeRule =
    ruleStack.length > 0 ? ruleStack[ruleStack.length - 1] : null;

  const handleSelectTerm = (entry: KtGlossaryEntry) => {
    setRuleStack((prev) => {
      const top = prev.length > 0 ? prev[prev.length - 1] : null;
      if (top && top.id === entry.id) return [];
      return [...prev, entry];
    });
  };

  const currentTeam: TeamRuntimeState =
    state.mode === 'pvp' && state.activeTurnSide === 'enemy'
      ? state.enemy
      : state.player;

  const allPloys = getCombinedPloysForRoster(currentTeam.roster.ploys);
  const strategyPloys = currentTeam.roster.ploys.filter(
    (p) => p.type === 'strategy'
  );
  const firefightPloys = currentTeam.roster.ploys.filter(
    (p) => p.type === 'firefight'
  );
  const activePloyCards = allPloys.filter((p) =>
    currentTeam.activePloys.includes(p.id)
  );

  const renderPloyCard = (p: PloyCard) => {
    const alreadyActive = currentTeam.activePloys.includes(p.id);
    const isStrat = p.type === 'strategy';
    const canToggleRefund =
      isStrat && alreadyActive && state.phase === 'strategy';
    const wrongPhase =
      (isStrat && state.phase !== 'strategy') ||
      (!isStrat && state.phase !== 'firefight');
    const canCastNew =
      !alreadyActive && !wrongPhase && currentTeam.cp >= p.cpCost;
    const btnEnabled = canToggleRefund || canCastNew;

    let btnLabel = `发动 (${p.cpCost}CP)`;
    if (canToggleRefund) {
      btnLabel = `撤回 (+${p.cpCost}CP)`;
    } else if (alreadyActive) {
      btnLabel = '本轮生效中';
    } else if (wrongPhase) {
      btnLabel = isStrat ? '仅战略阶段可用' : `交火阶段可用 (${p.cpCost}CP)`;
    } else if (currentTeam.cp < p.cpCost) {
      btnLabel = `CP 不足 (${p.cpCost}CP)`;
    } else {
      btnLabel = `叠加发动 (${p.cpCost}CP)`;
    }

    return (
      <div
        key={p.id}
        className={`ploy-card-item ${alreadyActive ? 'ploy-active' : ''}`}
        style={{
          border: alreadyActive
            ? '1.5px solid var(--ktcn-accent-border)'
            : '1px solid var(--ktcn-border)',
          borderRadius: 6,
          background: alreadyActive
            ? 'var(--ktcn-focus-bg)'
            : 'var(--ktcn-surface)',
          padding: '8px 10px',
          color: 'var(--ktcn-ink)',
        }}
      >
        <div
          className="ploy-card-top"
          style={{ alignItems: 'center', gap: 8, marginBottom: 5 }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 5,
            }}
          >
            <span
              className={`ktcn-status-pill ${
                isStrat ? 'is-conceal' : 'is-engage'
              }`}
            >
              {isStrat ? '战略' : '交火'}
            </span>
            <span className="ktcn-ap-badge">{p.cpCost}CP</span>
            <strong
              className="ploy-name"
              style={{ fontSize: 13.5, color: 'var(--ktcn-ink)' }}
            >
              {stripLeadingEmojiNoise(p.name)}
            </strong>
            <span className="ktcn-en-sub">{p.nameEn}</span>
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
        <p
          className="ploy-desc"
          style={{
            margin: 0,
            fontSize: 12.5,
            lineHeight: 1.54,
            color: 'var(--ktcn-ink)',
          }}
        >
          <KtTermText
            text={stripInlineEmojis(p.description)}
            onSelectTerm={handleSelectTerm}
            activeEntryId={activeRule?.id ?? null}
          />
        </p>
        {p.tabletopNote && (
          <div
            style={{
              marginTop: 5,
              paddingTop: 4,
              borderTop: '1px dashed var(--ktcn-hairline)',
              fontSize: 11.5,
              lineHeight: 1.48,
              color: 'var(--ktcn-ink-subtle)',
            }}
          >
            <KtTermText
              text={stripInlineEmojis(p.tabletopNote)}
              onSelectTerm={handleSelectTerm}
              activeEntryId={activeRule?.id ?? null}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal ktcn-modal-shell"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="阵营团策与教条"
        style={{
          background: 'var(--ktcn-surface)',
          color: 'var(--ktcn-ink)',
          border: '1px solid var(--ktcn-border)',
          outline: 'none',
          padding: '10px 12px 12px',
          maxWidth: 580,
        }}
      >
        {/* Slim Editorial Top Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            paddingBottom: 8,
            marginBottom: 8,
            borderBottom: '1px solid var(--ktcn-hairline)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: 15, fontWeight: 800 }}>
              阵营计谋与教条
            </strong>
            <span className="ktcn-ap-badge">可用 {currentTeam.cp}CP</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭阵营计谋"
            style={{
              width: 26,
              height: 26,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 4,
              border: '1px solid var(--ktcn-border)',
              background: 'var(--ktcn-surface-alt)',
              color: 'var(--ktcn-ink)',
              fontSize: 13,
              fontWeight: 800,
              cursor: 'pointer',
              padding: 0,
            }}
          >
            ✕
          </button>
        </div>

        {/* Inline Rule Focus Card when any glossary term is tapped */}
        {activeRule && (
          <KtRuleFocusCard
            entry={activeRule}
            canGoBack={ruleStack.length > 1}
            onBack={() =>
              setRuleStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : []))
            }
            onClose={() => setRuleStack([])}
            onSelectTerm={handleSelectTerm}
          />
        )}

        {/* CP Economy & Active Stack Bar */}
        <div
          style={{
            border: '1px solid var(--ktcn-border)',
            borderRadius: 6,
            background: 'var(--ktcn-surface-alt)',
            padding: '8px 10px',
            marginBottom: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
            fontSize: 12,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 6,
            }}
          >
            <span>
              当前持有：<strong>{currentTeam.cp} CP</strong>
            </span>
            <span className="ktcn-usage-tag is-available">
              本轮补给：
              {stripInlineEmojis(
                currentTeam.lastCpGainReason || `+${currentTeam.lastCpGain ?? 1} CP`
              )}
            </span>
          </div>
          <div style={{ color: 'var(--ktcn-ink-muted)', lineHeight: 1.48 }}>
            <strong>多计谋叠加规则：</strong>
            同一转折点内只要 CP 充足，可同时叠加发动多个不同计谋（同名计谋每轮限 1 次；战略阶段点击已选战略计谋可撤回并返还 CP）。
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 5,
            }}
          >
            <span style={{ fontWeight: 700, color: 'var(--ktcn-ink-subtle)' }}>
              本轮已叠加生效 ({activePloyCards.length})：
            </span>
            {activePloyCards.length === 0 ? (
              <span style={{ color: 'var(--ktcn-ink-subtle)' }}>暂未发动</span>
            ) : (
              activePloyCards.map((ap) => (
                <span key={ap.id} className="ktcn-usage-tag is-available">
                  {stripLeadingEmojiNoise(ap.name)}
                </span>
              ))
            )}
          </div>
        </div>

        {/* Faction Core Rule Box */}
        <div
          style={{
            border: '1px solid var(--ktcn-border)',
            borderRadius: 6,
            background: 'var(--ktcn-surface)',
            padding: '8px 10px',
            marginBottom: 10,
          }}
        >
          <div
            style={{
              fontSize: 13.5,
              fontWeight: 800,
              color: 'var(--ktcn-ink)',
              marginBottom: 4,
            }}
          >
            {stripLeadingEmojiNoise(currentTeam.roster.factionRuleTitle)}
          </div>
          <p
            style={{
              margin: 0,
              fontSize: 12.5,
              lineHeight: 1.54,
              color: 'var(--ktcn-ink-muted)',
            }}
          >
            <KtTermText
              text={stripInlineEmojis(currentTeam.roster.factionRuleDesc)}
              onSelectTerm={handleSelectTerm}
              activeEntryId={activeRule?.id ?? null}
            />
          </p>
        </div>

        {/* Sub-option switcher (Doctrina Imperatives / Chapter Tactics / Sagas) */}
        {currentTeam.roster.subOptions &&
          currentTeam.roster.subOptions.length > 0 && (
            <div
              style={{
                border: '1px solid var(--ktcn-border)',
                borderRadius: 6,
                background: 'var(--ktcn-surface-alt)',
                padding: '8px 10px',
                marginBottom: 10,
              }}
            >
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 800,
                  color: 'var(--ktcn-ink)',
                  marginBottom: 6,
                }}
              >
                {stripLeadingEmojiNoise(
                  currentTeam.roster.subOptionsTitle ?? '阵营教条'
                )}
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
                      style={{
                        border: active
                          ? '1.5px solid var(--ktcn-accent-border)'
                          : '1px solid var(--ktcn-border)',
                        background: active
                          ? 'var(--ktcn-accent-soft-bg)'
                          : 'var(--ktcn-surface)',
                        color: 'var(--ktcn-ink)',
                        textAlign: 'left',
                      }}
                    >
                      <div
                        className="sub-opt-name"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <span>{stripLeadingEmojiNoise(opt.name)}</span>
                        {active && (
                          <span className="ktcn-usage-tag is-available">
                            生效中
                          </span>
                        )}
                      </div>
                      <div
                        className="sub-opt-desc"
                        style={{ color: 'var(--ktcn-ink-muted)', marginTop: 3 }}
                      >
                        <KtTermText
                          text={stripInlineEmojis(opt.description)}
                          onSelectTerm={handleSelectTerm}
                          activeEntryId={activeRule?.id ?? null}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

        {/* Strategy Ploys Section */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
            marginBottom: 6,
            fontSize: 12.5,
            fontWeight: 800,
            color: 'var(--ktcn-ink)',
          }}
        >
          <span>战略计谋（本轮全局光环）</span>
          <span
            className={`ktcn-usage-tag ${
              state.phase === 'strategy' ? 'is-available' : 'is-used'
            }`}
          >
            {state.phase === 'strategy' ? '当前可多选/撤回' : '战略阶段已锁定'}
          </span>
        </div>
        <div
          className="ploy-cards-list"
          style={{ display: 'flex', flexDirection: 'column', gap: 7 }}
        >
          {strategyPloys.map(renderPloyCard)}
        </div>

        {/* Firefight Ploys Section */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
            marginTop: 12,
            marginBottom: 6,
            fontSize: 12.5,
            fontWeight: 800,
            color: 'var(--ktcn-ink)',
          }}
        >
          <span>交火计谋（战术即时叠加）</span>
          <span
            className={`ktcn-usage-tag ${
              state.phase === 'firefight' ? 'is-available' : 'is-used'
            }`}
          >
            {state.phase === 'firefight' ? '当前可随时叠加' : '进入交火后可用'}
          </span>
        </div>
        <div
          className="ploy-cards-list"
          style={{ display: 'flex', flexDirection: 'column', gap: 7 }}
        >
          {firefightPloys.map(renderPloyCard)}
        </div>

        {/* Universal Core KT Ploys Section */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
            marginTop: 12,
            marginBottom: 6,
            fontSize: 12.5,
            fontWeight: 800,
            color: 'var(--ktcn-ink)',
          }}
        >
          <span>通用核心计谋（全阵营共享）</span>
          <span
            className={`ktcn-usage-tag ${
              state.phase === 'strategy' || state.phase === 'firefight'
                ? 'is-available'
                : 'is-used'
            }`}
          >
            {state.phase === 'strategy'
              ? '可选通用战略'
              : state.phase === 'firefight'
              ? '可选通用交火'
              : '待进入阶段'}
          </span>
        </div>
        <div
          className="ploy-cards-list"
          style={{ display: 'flex', flexDirection: 'column', gap: 7 }}
        >
          {UNIVERSAL_PLOYS.map(renderPloyCard)}
        </div>

        <button
          type="button"
          className="kt-yellow-cta"
          onClick={onClose}
          style={{ marginTop: 12 }}
        >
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
              {sideTitle} ·{' '}
              {canSeeSecret ? team.tacOp.archetypeName : '暗牌封存中'}
            </div>
            <h3>
              {canSeeSecret
                ? `${team.tacOp.name} (${team.tacOp.nameEn}) — ${team.score.tacVp}/6 VP`
                : `已封存机密战术卡 — 当前已得 ${team.score.tacVp}/6 VP`}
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
                {privatePeekSide === side ? '重新遮蔽暗牌' : '本方私密查看'}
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
                  公开亮牌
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
            同屏双人防窥保护中：请确认对方指挥官未看屏幕后，点击右上角「本方私密查看」核对暗牌得分条件，或满足条件时点击「公开亮牌」。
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
          <span>杀戮区情报 &amp; 21VP 任务卡组</span>
          <span className="kt-rivet-dot" />
        </div>

        {/* 21VP Score Breakdown */}
        <div className="vp-summary-grid">
          <div className="vp-side-card player">
            <div className="vp-side-head">
              {state.mode === 'pvp' ? '1P 蓝方' : '我方'} ·{' '}
              {stripLeadingEmojiNoise(pTeam.roster.name)}
            </div>
            <div className="vp-big">{getTotalVp(pTeam)} VP</div>
            <div className="vp-detail-line">
              主任务 {pTeam.score.critVp}/6 · 战术卡 {pTeam.score.tacVp}/6 · 歼灭{' '}
              {pTeam.score.killVp}/6
            </div>
            <div className="vp-secret-line">
              {!isPvpActive || privatePeekSide === 'player'
                ? `主攻押注：【${primaryLabel(pTeam.primaryOp)}】(最高+3VP)`
                : '秘密主攻押注：终局收官揭晓（点下方私密查看可核对）'}
            </div>
          </div>

          <div className="vp-side-card enemy">
            <div className="vp-side-head">
              {state.mode === 'pvp' ? '2P 红方' : '敌方'} ·{' '}
              {stripLeadingEmojiNoise(eTeam.roster.name)}
            </div>
            <div className="vp-big">{getTotalVp(eTeam)} VP</div>
            <div className="vp-detail-line">
              主任务 {eTeam.score.critVp}/6 · 战术卡 {eTeam.score.tacVp}/6 · 歼灭{' '}
              {eTeam.score.killVp}/6
            </div>
            <div className="vp-secret-line">
              {state.screen === 'gameover' ||
              (isPvpActive && privatePeekSide === 'enemy')
                ? `主攻押注：【${primaryLabel(eTeam.primaryOp)}】(最高+3VP)`
                : '秘密主攻押注：终局收官揭晓'}
            </div>
          </div>
        </div>

        {/* Killzone Terrain Card */}
        <div className="ops-card-panel">
          <div className="ops-card-tag">
            杀戮区地形规则 · {state.killzone.nameEn}
          </div>
          <h3>{stripLeadingEmojiNoise(state.killzone.name)}</h3>
          <p>{stripInlineEmojis(state.killzone.specialRuleSummary)}</p>
          <div className="kt-coach-note">
            {stripInlineEmojis(state.killzone.tabletopNote)}
          </div>
        </div>

        {/* Crit Op Card */}
        <div className="ops-card-panel crit-card">
          <div className="ops-card-tag">
            共有主题任务卡 · {state.critOp.nameEn}
          </div>
          <h3>{stripLeadingEmojiNoise(state.critOp.name)}</h3>
          <p>{stripInlineEmojis(state.critOp.scoringRule)}</p>
          <div className="kt-coach-note">
            {stripInlineEmojis(state.critOp.tabletopNote)}
          </div>
        </div>

        {/* Tac Op Card(s) */}
        {renderTacOpSection(
          pTeam,
          'player',
          state.mode === 'pvp' ? '1P 蓝方专属机密战术卡' : '我方专属机密战术卡'
        )}
        {state.mode === 'pvp' &&
          renderTacOpSection(eTeam, 'enemy', '2P 红方专属机密战术卡')}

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
  const [ruleStack, setRuleStack] = useState<KtGlossaryEntry[]>([]);

  const activeRule =
    ruleStack.length > 0 ? ruleStack[ruleStack.length - 1] : null;

  const handleSelectTerm = (entry: KtGlossaryEntry) => {
    setRuleStack((prev) => {
      const top = prev.length > 0 ? prev[prev.length - 1] : null;
      if (top && top.id === entry.id) return [];
      return [...prev, entry];
    });
  };

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal ktcn-modal-shell"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="战锤 Kill Team 桌面过渡速通宝典"
        style={{
          background: 'var(--ktcn-surface)',
          color: 'var(--ktcn-ink)',
          border: '1px solid var(--ktcn-border)',
          outline: 'none',
          padding: '10px 12px 12px',
          maxWidth: 560,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            paddingBottom: 8,
            marginBottom: 8,
            borderBottom: '1px solid var(--ktcn-hairline)',
          }}
        >
          <strong style={{ fontSize: 15, fontWeight: 800 }}>
            桌面战锤 KT 规则速通与对照
          </strong>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭规则速通"
            style={{
              width: 26,
              height: 26,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 4,
              border: '1px solid var(--ktcn-border)',
              background: 'var(--ktcn-surface-alt)',
              color: 'var(--ktcn-ink)',
              fontSize: 13,
              fontWeight: 800,
              cursor: 'pointer',
              padding: 0,
            }}
          >
            ✕
          </button>
        </div>

        <p
          style={{
            margin: '0 0 8px',
            fontSize: 12.5,
            lineHeight: 1.55,
            color: 'var(--ktcn-ink-muted)',
          }}
        >
          本游戏每一项操作均严格对应现行{' '}
          <strong>Warhammer 40,000: Kill Team (三版 / Approved Ops)</strong>{' '}
          桌面机制——点击规则中的下划线词条即可原地展开词条说明。
        </p>

        {activeRule && (
          <KtRuleFocusCard
            entry={activeRule}
            canGoBack={ruleStack.length > 1}
            onBack={() =>
              setRuleStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : []))
            }
            onClose={() => setRuleStack([])}
            onSelectTerm={handleSelectTerm}
          />
        )}

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            marginTop: 8,
          }}
        >
          {TABLETOP_CODEX.map((entry, idx) => (
            <article
              key={idx}
              style={{
                border: '1px solid var(--ktcn-border)',
                borderRadius: 6,
                background: 'var(--ktcn-surface-alt)',
                padding: '9px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                }}
              >
                <span className="ktcn-ap-badge">{entry.badge}</span>
                <strong
                  style={{
                    fontSize: 13.5,
                    fontWeight: 800,
                    color: 'var(--ktcn-ink)',
                  }}
                >
                  {stripLeadingEmojiNoise(entry.title)}
                </strong>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 6,
                  fontSize: 12.5,
                  lineHeight: 1.52,
                }}
              >
                <span className="ktcn-usage-tag is-available">电子版</span>
                <span>
                  <KtTermText
                    text={stripInlineEmojis(entry.gameRule)}
                    onSelectTerm={handleSelectTerm}
                    activeEntryId={activeRule?.id ?? null}
                  />
                </span>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 6,
                  fontSize: 12.5,
                  lineHeight: 1.52,
                  color: 'var(--ktcn-ink-muted)',
                }}
              >
                <span className="ktcn-usage-tag is-used">实体桌面</span>
                <span>
                  <KtTermText
                    text={stripInlineEmojis(entry.tabletopRule)}
                    onSelectTerm={handleSelectTerm}
                    activeEntryId={activeRule?.id ?? null}
                  />
                </span>
              </div>
            </article>
          ))}
        </div>

        <button
          id="close-codex-btn"
          type="button"
          className="kt-yellow-cta"
          onClick={onClose}
          style={{ marginTop: 10 }}
        >
          <span>我已掌握，开始部署！</span>
        </button>
      </div>
    </div>
  );
};
