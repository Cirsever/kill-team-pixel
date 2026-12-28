import React from 'react';
import type { GameState } from '../types/game';
import {
  BOOTCAMP_STAGES,
  type BootcampStageId,
  buildBootcampStageState,
} from '../data/bootcamp';
import {
  type CommanderAccountProfile,
  buildMatchCosmeticsFromProfile,
} from '../data/commanderProgression';
import { ENDGAME_PUZZLES } from '../data/matchmaking';
import { stripLeadingEmojiNoise } from '../data/ktGlossary';
import { platformStorage } from '../platform';
import { sfx } from '../engine/sfx';

export const TACTICAL_PUZZLES = ENDGAME_PUZZLES;
export const TUTORIAL_DISMISSED_STORAGE_KEY = 'kt_tutorial_dismissed';

export interface BootcampAndPuzzlesPanelProps {
  profile: CommanderAccountProfile;
  onUpdateProfile: (next: CommanderAccountProfile) => void;
  onLaunchBattleState: (state: GameState) => void;
}

const STAGE_FACTION_BY_ID: Record<
  BootcampStageId,
  'space_wolves' | 'angels_of_death' | 'kommandos'
> = {
  bootcamp_1_stealth_move: 'space_wolves',
  bootcamp_2_vantage_dice: 'angels_of_death',
  bootcamp_3_melee_objective: 'kommandos',
};

export const BootcampAndPuzzlesPanel: React.FC<BootcampAndPuzzlesPanelProps> = ({
  profile,
  onUpdateProfile,
  onLaunchBattleState,
}) => {
  const completedBootcampCount = profile.bootcampCompletedStages.length;
  const clearedPuzzleCount = profile.clearedPuzzles.length;
  const totalBootcampGold = BOOTCAMP_STAGES.reduce(
    (sum, s) => sum + s.firstClearGold,
    0
  );
  const totalBootcampXp = BOOTCAMP_STAGES.reduce(
    (sum, s) => sum + s.firstClearXp,
    0
  );

  const handleToggleVeteranSkip = () => {
    sfx.playClick();
    const nextSkipped = !profile.tutorialSkippedByVeteran;
    platformStorage.setItem(
      TUTORIAL_DISMISSED_STORAGE_KEY,
      nextSkipped ? '1' : '0'
    );
    onUpdateProfile({
      ...profile,
      tutorialSkippedByVeteran: nextSkipped,
      updatedAt: Date.now(),
    });
  };

  const handleLaunchBootcamp = (stageId: BootcampStageId) => {
    sfx.playStormOrBuff();
    const factionId = STAGE_FACTION_BY_ID[stageId];
    const cosmetics = buildMatchCosmeticsFromProfile(profile, factionId);
    const stageState = buildBootcampStageState(stageId, cosmetics);
    onLaunchBattleState(stageState);
  };

  return (
    <div className="hub-panel-stack">
      {/* Top Veteran Fast-Track & Progress Header */}
      <div className="hub-section-header hub-bootcamp-header">
        <div>
          <span className="hub-terminal-kicker">TACTICAL TRIALS</span>
          <h2>新兵训练营与实战残局</h2>
          <p className="hub-section-sub">
            官方固定演练剧本，零队伍解锁门槛。首通 3 课直领{' '}
            <strong>
              +{totalBootcampGold} 金币 · +{totalBootcampXp} XP · 专属【神圣双头鹰金环底座】
            </strong>
          </p>
        </div>

        <div className="hub-veteran-toggle-card">
          <div className="hub-vt-copy">
            <strong>跳过引导 (老兵直通)</strong>
            <small>
              {profile.tutorialSkippedByVeteran
                ? '已开启：常规对局不再弹出新手引导提示（仍可随时完成训练营领奖）'
                : '关闭中：首次标准对战提供非阻断式新手引导提示'}
            </small>
          </div>
          <button
            id="veteran-skip-tutorial-toggle"
            type="button"
            role="switch"
            aria-checked={profile.tutorialSkippedByVeteran}
            className={`hub-switch-btn ${
              profile.tutorialSkippedByVeteran ? 'on' : ''
            }`}
            onClick={handleToggleVeteranSkip}
          >
            {profile.tutorialSkippedByVeteran ? '已开启' : '未开启'}
          </button>
        </div>
      </div>

      {/* Section A: 3-Stage Interactive Newbie Bootcamp */}
      <section className="hub-card-section">
        <div className="hub-card-sec-head">
          <div>
            <h3>三阶段交互式新兵训练营（每课约 90 秒）</h3>
            <p>
              自由英寸掩体潜行 → 2F 制高点破隐四步投骰 → 冲锋白刃夺点，快速掌握 KT3E 核心战术闭环。
            </p>
          </div>
          <span className="hub-progress-badge">
            已通关 {completedBootcampCount} / {BOOTCAMP_STAGES.length}
          </span>
        </div>

        <div className="hub-stage-grid">
          {BOOTCAMP_STAGES.map((stage) => {
            const cleared = profile.bootcampCompletedStages.includes(stage.id);
            return (
              <article
                key={stage.id}
                id={`bootcamp-card-${stage.id}`}
                className={`hub-stage-card ${cleared ? 'cleared' : ''}`}
              >
                <div className="hub-sc-top">
                  <span className="hub-sc-order">
                    第 {stage.orderIndex} 课 · {stage.estimatedTimeLabel}
                  </span>
                  {cleared ? (
                    <span className="hub-cleared-pill">已首通</span>
                  ) : (
                    <span className="hub-reward-pill">
                      +{stage.firstClearGold} 金币 · +{stage.firstClearXp} XP
                    </span>
                  )}
                </div>

                <h4>{stripLeadingEmojiNoise(stage.title)}</h4>
                <div className="hub-sc-en">{stage.subtitleEn}</div>
                <div className="hub-sc-matchup">
                  <span className="hub-side-dot blue" aria-hidden="true" />
                  <span>{stripLeadingEmojiNoise(stage.playerFactionLabel)}</span>
                  <span className="hub-vs-sep">VS</span>
                  <span className="hub-side-dot red" aria-hidden="true" />
                  <span>{stripLeadingEmojiNoise(stage.enemyFactionLabel)}</span>
                </div>
                <p className="hub-sc-summary">{stage.summary}</p>

                <ul className="hub-sc-objectives">
                  {stage.objectivesSummary.map((obj, idx) => (
                    <li key={idx}>{stripLeadingEmojiNoise(obj)}</li>
                  ))}
                </ul>

                {stage.bonusCosmeticLabel && (
                  <div className="hub-bonus-cosmetic-strip">
                    毕业限定奖励：<strong>{stripLeadingEmojiNoise(stage.bonusCosmeticLabel)}</strong>
                  </div>
                )}

                <button
                  id={`start-bootcamp-${stage.id}-btn`}
                  type="button"
                  className={cleared ? 'hub-btn-slate' : 'hub-btn-gold hub-bootcamp-cta-btn'}
                  onClick={() => handleLaunchBootcamp(stage.id)}
                >
                  {cleared ? (
                    `重温训练 (+${stage.replayXp} XP)`
                  ) : (
                    <>
                      <span>开始训练</span>
                      <span className="hub-gold-cta-chip">
                        +{stage.firstClearGold} 金币
                      </span>
                      <span>▸</span>
                    </>
                  )}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      {/* Section B: 3 Chess-Style Tactical Endgame Puzzles */}
      <section className="hub-card-section">
        <div className="hub-card-sec-head">
          <div>
            <h3>实战残局闯关（一回合战术破局）</h3>
            <p>
              3 局高强度定式残局，首次破局每关奖励{' '}
              <strong>+150 金币 · +90 XP · +15 ELO</strong>，锤炼连招与计谋时机。
            </p>
          </div>
          <span className="hub-progress-badge">
            已破局 {clearedPuzzleCount} / {TACTICAL_PUZZLES.length}
          </span>
        </div>

        <div className="hub-stage-grid">
          {TACTICAL_PUZZLES.map((pz) => {
            const cleared = profile.clearedPuzzles.includes(pz.meta.id);
            return (
              <article
                key={pz.meta.id}
                id={`puzzle-card-${pz.meta.id}`}
                className={`hub-stage-card puzzle ${cleared ? 'cleared' : ''}`}
              >
                <div className="hub-sc-top">
                  <span className="hub-sc-order">
                    {stripLeadingEmojiNoise(pz.meta.difficultyLabel)}
                  </span>
                  {cleared ? (
                    <span className="hub-cleared-pill">已破局</span>
                  ) : (
                    <span className="hub-reward-pill">
                      +150 金币 · +90 XP · +15 ELO
                    </span>
                  )}
                </div>

                <h4>{stripLeadingEmojiNoise(pz.meta.title)}</h4>
                <div className="hub-sc-matchup">
                  <span className="hub-side-dot blue" aria-hidden="true" />
                  <span>{stripLeadingEmojiNoise(pz.playerFactionLabel)}</span>
                  <span className="hub-vs-sep">VS</span>
                  <span className="hub-side-dot red" aria-hidden="true" />
                  <span>{stripLeadingEmojiNoise(pz.enemyFactionLabel)}</span>
                </div>
                <p className="hub-sc-summary">{pz.meta.goalDesc}</p>

                <button
                  id={`start-${pz.meta.id}-btn`}
                  type="button"
                  className={cleared ? 'hub-btn-slate' : 'hub-btn-brass'}
                  onClick={() => {
                    sfx.playStormOrBuff();
                    const pState = pz.buildState();
                    const cosmetics = buildMatchCosmeticsFromProfile(
                      profile,
                      pState.player.roster.factionId
                    );
                    onLaunchBattleState({
                      ...pState,
                      cosmetics,
                      clockConfig: {
                        enabled: false,
                        stepSeconds: 0,
                        reserveSeconds: 0,
                        blitzSeconds: 10,
                      },
                      turnClockSeconds: 0,
                    });
                  }}
                >
                  {cleared ? '再次演练破局 ▸' : '进入残局 · 领 +150 金币 ▸'}
                </button>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
};
