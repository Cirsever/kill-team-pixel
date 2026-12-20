import React, { useState } from 'react';
import type { GameState, TeamSide } from '../types/game';
import { sfx } from '../engine/sfx';
import { PixelD6Cube } from './PixelDiceRoller';
import { WingedSkullCrest } from './ImperialCrests';

interface InitiativeModalProps {
  state: GameState;
  onRollInitiative: (isReroll: boolean) => void;
  onConfirmInitiative: (chosenFirstSide: TeamSide) => void;
}

export const InitiativeModal: React.FC<InitiativeModalProps> = ({
  state,
  onRollInitiative,
  onConfirmInitiative,
}) => {
  const [isAnimating, setIsAnimating] = useState(false);
  const info = state.strategyInfo;

  const hasPackLeaderReroll =
    state.player.roster.id === 'sw_wolf_scouts' &&
    !info.rerollUsed &&
    state.operatives.some(
      (o) =>
        o.side === 'player' &&
        o.hp > 0 &&
        o.template.passives.some((p) => p.id === 'alpha_instinct')
    );

  const triggerRoll = (isReroll = false) => {
    sfx.playDiceClatter(2);
    setIsAnimating(true);
    onRollInitiative(isReroll);
    setTimeout(() => {
      setIsAnimating(false);
    }, 620);
  };

  const canHumanChooseOrder =
    info.rolled &&
    !isAnimating &&
    (info.winnerSide === 'player' ||
      (state.mode === 'pvp' && info.winnerSide === 'enemy') ||
      (state.mode === 'online_pvp' && state.onlineRole === info.winnerSide));

  return (
    <div className="kt-modal-backdrop">
      <div
        className="kt-parchment-modal initiative-modal"
        role="dialog"
        aria-label="先攻投骰对决"
      >
        <WingedSkullCrest variant="dice" />
        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>第 {state.turningPoint} / 4 轮 · 先攻拼点 (INITIATIVE)</span>
          <span className="kt-rivet-dot" />
        </div>

        <p className="init-desc">
          桌面规则：每个转折点开始时，双方各投 1 颗 D6 争夺先攻权；胜者可自主决定由<strong>谁先激活第一名特工</strong>！
        </p>

        {/* Explicit Per-Turn CP Gain Rule & Current CP Totals */}
        <div className="init-cp-supply-box">
          <div className="init-cp-supply-head">
            <span>⚡ 第 {state.turningPoint} 转折点 · 指挥点 (CP) 补给规则</span>
            <span className="init-cp-holdings">
              当前持有：🔵 {state.player.cp} CP · 🔴 {state.enemy.cp} CP
            </span>
          </div>
          <div className="init-cp-supply-desc">
            {state.turningPoint === 1 ? (
              <>
                首轮补给：确认本轮先后手后，<strong>蓝红双方各获得 +1 CP</strong>（加上开局基础 2 CP，首轮各有 3 CP 可叠加发动多个团策）！
              </>
            ) : (
              <>
                KT3E 追赶机制：本轮<strong>先手激活方获得 +1 CP</strong>，<strong>后手激活方获得 +2 CP 追赶补偿</strong>！让出先手可多拿 1 CP 爆发多张团策。
              </>
            )}
          </div>
        </div>

        {/* Blue vs Red Pixel D6 Arena */}
        <div className="init-dice-arena">
          <div className="init-side-col">
            <div className="init-team-tag blue">
              🔵 蓝方 · {state.player.roster.name.split(' · ')[0]} ({state.player.cp} CP)
            </div>
            <PixelD6Cube
              value={info.rolled ? info.playerRoll : undefined}
              variant={info.rolled ? 'blue' : 'unrolled'}
              isTumbling={isAnimating}
              label={
                info.rolled ? `${info.playerRoll} 点` : '等待投掷'
              }
            />
          </div>

          <div className="init-vs-center">VS</div>

          <div className="init-side-col">
            <div className="init-team-tag red">
              🔴 红方 · {state.enemy.roster.name.split(' · ')[0]} ({state.enemy.cp} CP)
            </div>
            <PixelD6Cube
              value={info.rolled ? info.enemyRoll : undefined}
              variant={info.rolled ? 'red' : 'unrolled'}
              isTumbling={isAnimating}
              label={
                info.rolled ? `${info.enemyRoll} 点` : '等待投掷'
              }
            />
          </div>
        </div>

        {/* Roll Result & Tie-breaker note */}
        {info.rolled && !isAnimating && (
          <div className="init-outcome-box">
            {info.tieBreakNote && (
              <div className="init-tie-note">⚖️ {info.tieBreakNote}</div>
            )}
            <div className="init-winner-line">
              {info.winnerSide === 'player'
                ? '🏆 蓝方赢得先攻决定权！请选择本轮激活先后顺序（决定双方 CP 补给）：'
                : state.mode === 'pve'
                ? `⚠️ 敌方 AI 赢得先攻拼点（敌方先手 +1 CP，我方后手获 +${state.turningPoint === 1 ? 1 : 2} CP）！`
                : '🏆 红方赢得先攻决定权！请选择本轮激活先后顺序（决定双方 CP 补给）：'}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        {!info.rolled ? (
          <button
            id="roll-initiative-btn"
            type="button"
            className="kt-yellow-cta"
            onClick={() => triggerRoll(false)}
          >
            <span>🎲 手动投掷先攻骰！</span>
          </button>
        ) : isAnimating ? (
          <button type="button" className="kt-yellow-cta" disabled>
            <span>🎲 先攻骰翻滚中...</span>
          </button>
        ) : (
          <div className="init-decision-stack">
            {hasPackLeaderReroll && info.winnerSide === 'enemy' && (
              <button
                id="reroll-initiative-btn"
                type="button"
                className="kt-secondary-cta"
                onClick={() => triggerRoll(true)}
              >
                🐺 发动【侦察队长·头狼直觉】免费重投我方先攻骰！
              </button>
            )}

            {canHumanChooseOrder ? (
              <div className="init-choice-grid">
                <button
                  id="choose-go-first-btn"
                  type="button"
                  className="kt-yellow-cta"
                  onClick={() => {
                    sfx.playStormOrBuff();
                    onConfirmInitiative(info.winnerSide!);
                  }}
                >
                  <span>
                    ⚡ {info.winnerSide === 'player' ? '蓝方' : '红方'}先手激活 (+1 CP)
                  </span>
                </button>
                <button
                  id="choose-go-second-btn"
                  type="button"
                  className="cream-rivet-btn pass-first-btn"
                  onClick={() => {
                    sfx.playClick();
                    onConfirmInitiative(
                      info.winnerSide === 'player' ? 'enemy' : 'player'
                    );
                  }}
                >
                  🕵️ 让对手先动 · 我方后手 (+{state.turningPoint === 1 ? 1 : 2} CP)
                </button>
              </div>
            ) : (
              <button
                id="accept-enemy-initiative-btn"
                type="button"
                className="kt-yellow-cta"
                onClick={() => {
                  sfx.playClick();
                  onConfirmInitiative('enemy');
                }}
              >
                <span>
                  ⚔️ 领取 +{state.turningPoint === 1 ? 1 : 2} CP 并进入战略阶段
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
