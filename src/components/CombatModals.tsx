import React, { useEffect, useState } from 'react';
import type {
  GameState,
  MeleeDuelState,
  PloyCard,
  RolledDie,
  ShootingResolutionState,
} from '../types/game';
import { sfx } from '../engine/sfx';
import { getOperativeDataUrl } from '../renderer/pixelSprites';
import { getCombinedPloysForRoster } from '../data/tactics';
import { isNobzGrot, isNonGrotNob } from '../engine/combat';
import { AnimatedDiceRow } from './PixelDiceRoller';

interface ShootingModalProps {
  state: GameState;
  seq: ShootingResolutionState;
  onCancelTargetPreview: () => void;
  onConfirmLockTarget: () => void;
  onRollAttackDice: () => void;
  onRollDefenseDice: () => void;
  onCommandRerollAttackDie: (dieId: string) => void;
  onCommandRerollDefenseDie: (dieId: string) => void;
  onApplyFinalDamage: () => void;
  onToggleFastDice?: () => void;
  onQuickActivatePloy?: (ploy: PloyCard) => void;
  onFlipNobzEngageAndRile?: (
    side: 'attacker' | 'defender',
    flipToEngage: boolean,
    gainRiled: boolean
  ) => void;
  onTriggerRiledIgnoreShooting?: () => void;
  onTriggerLuckyGrotShooting?: (side: 'attacker' | 'defender') => void;
}

export const ShootingModal: React.FC<ShootingModalProps> = ({
  state,
  seq,
  onCancelTargetPreview,
  onConfirmLockTarget,
  onRollAttackDice,
  onRollDefenseDice,
  onCommandRerollAttackDie,
  onCommandRerollDefenseDie,
  onApplyFinalDamage,
  onToggleFastDice,
  onQuickActivatePloy,
  onFlipNobzEngageAndRile,
  onTriggerRiledIgnoreShooting,
  onTriggerLuckyGrotShooting,
}) => {
  const [atkAnimDone, setAtkAnimDone] = useState(false);
  const [defAnimDone, setDefAnimDone] = useState(false);

  // When AI initiates a shot against Player, seq opens at 'roll_defense' with attackDice already rolled — play clatter SFX immediately!
  useEffect(() => {
    if (seq.attackDice.length > 0 && seq.stage === 'roll_defense') {
      sfx.playDiceClatter(seq.attackDice.length);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq.attackerId, seq.defenderId]);

  const attacker = state.operatives.find((o) => o.uid === seq.attackerId);
  const defender = state.operatives.find((o) => o.uid === seq.defenderId);
  if (!attacker || !defender) return null;

  const atkTeam = attacker.side === 'player' ? state.player : state.enemy;
  const defTeam = defender.side === 'player' ? state.player : state.enemy;
  const humanSide =
    state.mode === 'pvp'
      ? state.activeTurnSide
      : state.mode === 'online_pvp'
      ? state.onlineRole
      : 'player';
  const humanTeam = humanSide === 'enemy' ? state.enemy : state.player;
  const humanAllPloys = getCombinedPloysForRoster(humanTeam.roster.ploys);
  const humanFirefightPloys = humanAllPloys.filter(
    (p) => p.type === 'firefight'
  );
  const humanActiveAllPloys = humanAllPloys.filter((p) =>
    humanTeam.activePloys.includes(p.id)
  );

  const canHumanControlAtk =
    state.mode === 'online_pvp'
      ? state.onlineRole === attacker.side
      : attacker.side === 'player' || state.mode !== 'pve';
  const canHumanControlDef =
    state.mode === 'online_pvp'
      ? state.onlineRole === defender.side
      : defender.side === 'player' || state.mode !== 'pve';

  const canHumanRerollAtk =
    atkAnimDone &&
    (seq.stage === 'roll_defense' || seq.stage === 'settled') &&
    canHumanControlAtk &&
    !seq.attackerRerolled &&
    (atkTeam.cp >= 1 || atkTeam.freeRerollAvailable);

  const canHumanRerollDef =
    defAnimDone &&
    seq.stage === 'settled' &&
    canHumanControlDef &&
    !seq.defenderRerolled &&
    (defTeam.cp >= 1 || defTeam.freeRerollAvailable);

  const stepNum =
    seq.stage === 'confirm_target'
      ? 1
      : seq.stage === 'roll_attack'
      ? 2
      : seq.stage === 'roll_defense'
      ? 3
      : 4;

  const atkHitsCount = seq.attackDice.filter(
    (d) => d.status === 'crit' || d.status === 'normal'
  ).length;
  const atkCritsCount = seq.attackDice.filter((d) => d.status === 'crit').length;

  const netDamageAfterDr = Math.max(
    0,
    seq.totalDamage - seq.drSavedDamage - (seq.riledIgnoredDamage ?? 0)
  );

  const showDefMightBar =
    onFlipNobzEngageAndRile &&
    canHumanControlDef &&
    isNonGrotNob(defender) &&
    (seq.stage === 'roll_defense' || seq.stage === 'confirm_target') &&
    (defender.order === 'conceal' || (defender.riledTokens ?? 0) < 1);

  const showAtkMightBar =
    onFlipNobzEngageAndRile &&
    canHumanControlAtk &&
    isNonGrotNob(attacker) &&
    (seq.stage === 'confirm_target' || seq.stage === 'roll_attack') &&
    (attacker.order === 'conceal' || (attacker.riledTokens ?? 0) < 1);

  const luckyGrotAtkReady =
    Boolean(onTriggerLuckyGrotShooting) &&
    canHumanControlAtk &&
    isNobzGrot(attacker) &&
    seq.stage === 'roll_defense' &&
    atkAnimDone &&
    !seq.luckyGrotUsedAtk &&
    !seq.attackerRerolled &&
    seq.attackDice.some((d) => d.status === 'fail');

  const luckyGrotDefReady =
    Boolean(onTriggerLuckyGrotShooting) &&
    canHumanControlDef &&
    isNobzGrot(defender) &&
    seq.stage === 'settled' &&
    defAnimDone &&
    !seq.luckyGrotUsedDef &&
    !seq.defenderRerolled &&
    seq.defenseDice.some((d) => d.status === 'fail');

  const atkSkinId =
    attacker.side === 'player'
      ? state.cosmetics?.playerSkinId
      : state.cosmetics?.enemySkinId;
  const defSkinId =
    defender.side === 'player'
      ? state.cosmetics?.playerSkinId
      : state.cosmetics?.enemySkinId;
  const atkVfxId =
    attacker.side === 'player'
      ? state.cosmetics?.playerVfxId
      : state.cosmetics?.enemyVfxId;
  const defVfxId =
    defender.side === 'player'
      ? state.cosmetics?.playerVfxId
      : state.cosmetics?.enemyVfxId;

  return (
    <div className="kt-modal-backdrop">
      <div
        className="kt-parchment-modal combat-modal"
        role="dialog"
        aria-label="远程射击分步投骰"
      >
        <div className="kt-crimson-banner" style={{ paddingRight: 14 }}>
          <span className="kt-rivet-dot" />
          <span>🔫 远程交火投骰 · SHOOTING</span>
          {onToggleFastDice && (
            <button
              type="button"
              className={`fast-dice-toggle-pill ${state.fastDiceMode ? 'on' : ''}`}
              onClick={onToggleFastDice}
              title="开启后锁定目标即一步同投攻防双骰池（大幅减少点击次数），仍保留CP重投与激怒免伤窗口"
            >
              {state.fastDiceMode ? '⚡ 极速一投: 开' : '🎲 逐步投骰 (可切极速)'}
            </button>
          )}
        </div>

        {/* 4-Step Progress Indicator */}
        <div className="combat-step-stepper">
          <span className={`step-pill ${stepNum >= 1 ? 'on' : ''} ${stepNum === 1 ? 'cur' : ''}`}>
            ① 确认与预估
          </span>
          <span className={`step-pill ${stepNum >= 2 ? 'on' : ''} ${stepNum === 2 ? 'cur' : ''}`}>
            ② 攻击投骰
          </span>
          <span className={`step-pill ${stepNum >= 3 ? 'on' : ''} ${stepNum === 3 ? 'cur' : ''}`}>
            ③ 防御投骰
          </span>
          <span className={`step-pill ${stepNum >= 4 ? 'on' : ''} ${stepNum === 4 ? 'cur' : ''}`}>
            ④ 伤害结算
          </span>
        </div>

        {/* Inline Multi-Ploy Quick Cast Bar inside Shooting Modal */}
        {onQuickActivatePloy &&
          (seq.stage === 'confirm_target' ||
            seq.stage === 'roll_defense' ||
            seq.stage === 'settled') && (
            <div className="combat-inline-ploy-bar">
              <span className="combat-ploy-bar-label">
                🏳️ 团策叠加 ({humanTeam.cp} CP)：
              </span>
              {humanActiveAllPloys.map((ap) => (
                <span key={ap.id} className="combat-ploy-active-chip" title={ap.description}>
                  ✅ {ap.name}
                </span>
              ))}
              {humanFirefightPloys
                .filter((fp) => !humanTeam.activePloys.includes(fp.id))
                .map((fp) => {
                  const isLuckyGrot = fp.id === 'ploy_nobz_lucky_grot';
                  const isUpForScrap = fp.id === 'ploy_nobz_up_for_a_scrap';
                  if (
                    fp.id === 'ploy_nobz_duff_up' ||
                    fp.id === 'ploy_nobz_ere_we_go'
                  ) {
                    return null;
                  }
                  if (isLuckyGrot && !luckyGrotAtkReady && !luckyGrotDefReady) {
                    return null;
                  }
                  if (
                    isUpForScrap &&
                    !(
                      seq.stage === 'settled' &&
                      defAnimDone &&
                      !seq.upForAScrapUsed &&
                      canHumanControlDef &&
                      isNonGrotNob(defender) &&
                      defender.order === 'engage' &&
                      defender.hp - netDamageAfterDr > 0 &&
                      netDamageAfterDr > 0 &&
                      seq.targeting.distanceInches <= 2.05
                    )
                  ) {
                    return null;
                  }
                  const shortHint =
                    fp.id === 'ploy_univ_suppress'
                      ? '重投1未中'
                      : fp.id === 'ploy_univ_go_to_ground'
                      ? '切隐蔽+遮蔽'
                      : fp.id === 'ploy_nobz_up_for_a_scrap'
                      ? '2"反击1D3+1'
                      : fp.id === 'ploy_nobz_lucky_grot'
                      ? '改1骰为最高'
                      : '';
                  return (
                    <button
                      key={fp.id}
                      type="button"
                      className="combat-ploy-cast-chip"
                      disabled={humanTeam.cp < fp.cpCost}
                      title={fp.description}
                      onClick={() => {
                        sfx.playStormOrBuff();
                        if (isLuckyGrot && onTriggerLuckyGrotShooting) {
                          onTriggerLuckyGrotShooting(
                            luckyGrotDefReady ? 'defender' : 'attacker'
                          );
                        } else {
                          onQuickActivatePloy(fp);
                        }
                      }}
                    >
                      + {fp.name}
                      {shortHint ? `(${shortHint})` : ''} · {fp.cpCost}CP
                    </button>
                  );
                })}
            </div>
          )}

        {/* Might Makes Right: Collect Attack / Defense Dice Conceal->Engage & Gain Riled */}
        {(showAtkMightBar || showDefMightBar) && (
          <div className="combat-inline-ploy-bar" style={{ background: '#3b1512', borderColor: '#f59e0b' }}>
            <span
              className="combat-ploy-bar-label"
              style={{ color: '#fde68a' }}
              title="KT3E 强者为王：抓取攻防骰时可将隐蔽翻为交战并获 1 枚激怒；但本行动刚获得的激怒不可同行动内消耗免伤"
            >
              😡 强者为王 (抓取攻防骰 · 本行动获激怒后下回合起可用)：
            </span>
            {showAtkMightBar && (
              <button
                type="button"
                className="combat-ploy-cast-chip"
                onClick={() =>
                  onFlipNobzEngageAndRile!(
                    'attacker',
                    attacker.order === 'conceal',
                    (attacker.riledTokens ?? 0) < 1
                  )
                }
              >
                {attacker.order === 'conceal' ? '⚔️ 攻手转交战' : ''}
                {(attacker.riledTokens ?? 0) < 1 ? ' + 😡获得激怒' : ''}
              </button>
            )}
            {showDefMightBar && (
              <button
                type="button"
                className="combat-ploy-cast-chip"
                onClick={() =>
                  onFlipNobzEngageAndRile!(
                    'defender',
                    defender.order === 'conceal',
                    (defender.riledTokens ?? 0) < 1
                  )
                }
              >
                {defender.order === 'conceal' ? '⚔️ 守方转交战' : ''}
                {(defender.riledTokens ?? 0) < 1 ? ' + 😡获得激怒' : ''}
              </button>
            )}
          </div>
        )}

        {/* Combatants Header */}
        <div className="combat-vs-row">
          <div className="combat-fighter-card">
            <img
              src={getOperativeDataUrl(attacker.template, true, atkSkinId)}
              alt={attacker.template.shortName}
              className="kt-pixel-img combat-avatar"
            />
            <div>
              <div className="fighter-name">{attacker.template.shortName}</div>
              <div className="fighter-wep">{seq.weapon.name}</div>
              <div className="fighter-sub">
                {seq.expectedAttackDice}骰 · {seq.expectedHit}+命中 (暴击{seq.expectedCrit}+) · 伤
                {seq.weapon.dmgNormal}/{seq.weapon.dmgCrit}
              </div>
            </div>
          </div>

          <div className="combat-vs-badge">VS</div>

          <div className="combat-fighter-card right">
            <div>
              <div className="fighter-name">{defender.template.shortName}</div>
              <div className="fighter-wep">
                HP {defender.hp}/{defender.maxHp} · 护甲 {seq.expectedSave}+
              </div>
              <div className="fighter-sub">
                距离 {seq.targeting.distanceInches}"
                {seq.targeting.inCover ? ' · 🛡️有掩体' : ' · 无掩体'}
              </div>
            </div>
            <img
              src={getOperativeDataUrl(defender.template, true, defSkinId)}
              alt={defender.template.shortName}
              className="kt-pixel-img combat-avatar"
            />
          </div>
        </div>

        {/* Pre-Roll Modifier Callouts */}
        {(seq.stage === 'confirm_target' ? seq.previewModifiers : seq.summaryLines).length > 0 && (
          <div className="combat-notes-list">
            {(seq.stage === 'confirm_target' ? seq.previewModifiers : seq.summaryLines).map(
              (line, idx) => (
                <div key={idx} className="combat-note-item">
                  {line}
                </div>
              )
            )}
          </div>
        )}

        {/* ATTACK DICE TRAY */}
        <div
          className={`dice-tray-box ${
            seq.stage === 'roll_attack' ? 'active-duel-turn' : ''
          }`}
        >
          <div className="dice-tray-header">
            <span>
              ⚔️ 攻击骰池 ({attacker.template.shortName} · 预计 {seq.expectedAttackDice} 颗 ·{' '}
              {seq.expectedHit}+ 命中)
            </span>
            {seq.attackDice.length > 0 && atkAnimDone && (
              <span className="tray-hit-summary">
                有效命中：<strong>{atkHitsCount}</strong> 颗
                {atkCritsCount > 0 ? ` (含 ${atkCritsCount} 暴击!)` : ''}
              </span>
            )}
          </div>

          <AnimatedDiceRow
            dice={seq.attackDice}
            expectedCount={seq.expectedAttackDice}
            rollTriggerKey={`atk_${seq.attackDice.length}_${seq.attackerId}`}
            canRerollFail={canHumanRerollAtk}
            diceSkinId={atkVfxId}
            onRerollDie={onCommandRerollAttackDie}
            onAnimationComplete={() => {
              setAtkAnimDone(true);
              if (seq.attackDice.some((d) => d.status === 'crit')) {
                sfx.playCritChime();
              }
            }}
          />

          {canHumanRerollAtk && seq.attackDice.some((d) => d.status === 'fail') && (
            <div className="reroll-hint" style={{ marginTop: 6 }}>
              🎲 提示：可点击上方任意未中骰消耗{' '}
              {atkTeam.freeRerollAvailable ? '免费重投机会' : '1 CP'} 重投！
            </div>
          )}
        </div>

        {/* DEFENSE DICE TRAY */}
        <div
          className={`dice-tray-box ${
            seq.stage === 'roll_defense' && atkAnimDone ? 'active-duel-turn' : ''
          }`}
        >
          <div className="dice-tray-header">
            <span>
              🛡️ 防御护甲骰池 ({defender.template.shortName} · 预计 {seq.expectedDefenseDice} 颗 ·{' '}
              {seq.expectedSave}+ 成功)
            </span>
            {seq.expectedAutoCover > 0 && seq.defenseDice.length === 0 && (
              <span className="tray-hit-summary">
                含 {seq.expectedAutoCover} 颗掩体保底防骰
              </span>
            )}
          </div>

          <AnimatedDiceRow
            dice={seq.defenseDice}
            expectedCount={seq.expectedDefenseDice}
            autoCoverCount={seq.expectedAutoCover}
            piercedCount={seq.piercingApplied}
            rollTriggerKey={`def_${seq.defenseDice.length}_${seq.defenderId}`}
            canRerollFail={canHumanRerollDef}
            diceSkinId={defVfxId}
            onRerollDie={onCommandRerollDefenseDie}
            onAnimationComplete={() => setDefAnimDone(true)}
          />

          {canHumanRerollDef && seq.defenseDice.some((d) => d.status === 'fail') && (
            <div className="reroll-hint" style={{ marginTop: 6 }}>
              🎲 提示：可点击失败护甲骰消耗{' '}
              {defTeam.freeRerollAvailable ? '免费重投机会' : '1 CP'} 重投！
            </div>
          )}
        </div>

        {/* STEP 4 SETTLEMENT SUMMARY (only shown once Defense Dice finish landing or 0 defense dice) */}
        {seq.stage === 'settled' && (defAnimDone || seq.defenseDice.length === 0) && (
          <div className="combat-result-banner">
            <div>
              穿透结算：未挡普通命中 <strong>{seq.finalNormalHits}</strong> 颗 · 未挡暴击{' '}
              <strong>{seq.finalCritHits}</strong> 颗
              {seq.ironHaloSaved > 0 && ` (力场减免 ${seq.ironHaloSaved} 伤)`}
            </div>
            {seq.drRolls && seq.drRolls.length > 0 && (
              <div className="dr-rolls-line">
                ☣️ 顽强免伤检定：
                {seq.drRolls
                  .map((r) => `[${r.val}${r.saved ? '✓免伤' : ''}]`)
                  .join(' ')}{' '}
                → 抵消 {seq.drSavedDamage} 点伤害！
              </div>
            )}
            {seq.riledSpentInAction && seq.riledIgnoreRoll !== undefined && (
              <div className="dr-rolls-line" style={{ color: '#fde68a', background: 'rgba(127, 29, 29, 0.72)', padding: '4px 8px', borderRadius: 6, marginTop: 4 }}>
                😡 激怒 1D6 免伤投骰：[{seq.riledIgnoreRoll}] → 免除{' '}
                <strong>{seq.riledIgnoredDamage ?? 0}</strong> 点普通伤害！
              </div>
            )}
            {canHumanControlDef &&
              isNonGrotNob(defender) &&
              seq.riledGainedInAction &&
              seq.totalDamage - seq.drSavedDamage > 0 && (
                <div className="dr-rolls-line" style={{ opacity: 0.9, marginTop: 4 }}>
                  ⏳ 本次行动刚因强者为王获得【激怒】，按 KT3E 规则不可在同次行动内立即消耗免伤（下一击起可用）
                </div>
              )}
            {onTriggerRiledIgnoreShooting &&
              canHumanControlDef &&
              isNonGrotNob(defender) &&
              defender.order === 'engage' &&
              ((defender.riledTokens ?? 0) > 0 || seq.riledAvailableAtStart) &&
              !seq.riledSpentInAction &&
              !seq.riledGainedInAction &&
              seq.totalDamage - seq.drSavedDamage > 0 && (() => {
                const eligibleNormal = Math.max(
                  0,
                  Math.min(
                    seq.totalDamage - seq.drSavedDamage,
                    seq.riledEligibleNormalDamage ?? 0
                  )
                );
                if (eligibleNormal <= 0) {
                  return (
                    <div className="dr-rolls-line" style={{ opacity: 0.85, marginTop: 4 }}>
                      ⚠️ 本次受伤全为暴击/毁灭伤害，按规则不可消耗【激怒】1D6 免伤
                    </div>
                  );
                }
                return (
                  <button
                    id="trigger-riled-ignore-shoot-btn"
                    type="button"
                    className="kt-secondary-cta"
                    style={{ marginTop: 6, borderColor: '#f59e0b', color: '#fde68a', background: '#7f1d1d' }}
                    onClick={() => {
                      sfx.playDiceClatter(1);
                      onTriggerRiledIgnoreShooting();
                    }}
                  >
                    😡 消耗【激怒】投 1D6 免疫普通伤害（可抵消至多 {eligibleNormal} 伤）
                  </button>
                );
              })()}
            <div className="combat-dmg-big">
              最终造成 <span>{netDamageAfterDr}</span> 点伤害！ (剩余 HP：
              {Math.max(0, defender.hp - netDamageAfterDr)}/{defender.maxHp})
            </div>
          </div>
        )}

        {/* STAGE ACTION FOOTER BUTTONS */}
        {seq.stage === 'confirm_target' && (
          <div className="stage-btn-pair">
            <button
              id="cancel-shoot-preview-btn"
              type="button"
              className="cream-rivet-btn cancel-half-btn"
              onClick={onCancelTargetPreview}
            >
              ↩ 取消重选目标
            </button>
            <button
              id="confirm-lock-shoot-btn"
              type="button"
              className="kt-yellow-cta"
              onClick={() => {
                sfx.playClick();
                onConfirmLockTarget();
              }}
            >
              <span>🎯 确认攻击！(消耗 {seq.apCost} AP)</span>
            </button>
          </div>
        )}

        {seq.stage === 'roll_attack' && (
          <button
            id="roll-attack-dice-btn"
            type="button"
            className="kt-yellow-cta"
            onClick={() => {
              setAtkAnimDone(false);
              sfx.playDiceClatter(seq.expectedAttackDice);
              onRollAttackDice();
            }}
          >
            <span>🎲 手动投掷攻击骰 ({seq.expectedAttackDice} 颗)！</span>
          </button>
        )}

        {seq.stage === 'roll_defense' && (
          <button
            id="roll-defense-dice-btn"
            type="button"
            className="kt-yellow-cta"
            disabled={!atkAnimDone}
            onClick={() => {
              setDefAnimDone(false);
              sfx.playDiceClatter(Math.max(1, seq.expectedDefenseDice));
              onRollDefenseDice();
            }}
          >
            <span>
              {!atkAnimDone
                ? '🎲 攻击骰翻滚结算中...'
                : defender.side === 'player'
                ? `🛡️ 手动投掷我方护甲骰 (${seq.expectedDefenseDice} 颗)！`
                : `🛡️ 投掷防御方护甲骰 (${seq.expectedDefenseDice} 颗)！`}
            </span>
          </button>
        )}

        {seq.stage === 'settled' && (
          <button
            id="confirm-shooting-btn"
            type="button"
            className="kt-yellow-cta"
            disabled={!(defAnimDone || seq.defenseDice.length === 0)}
            onClick={onApplyFinalDamage}
          >
            <span>
              {!(defAnimDone || seq.defenseDice.length === 0)
                ? '🎲 护甲骰翻滚结算中...'
                : '⚡ 确认结算伤害'}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};

interface MeleeModalProps {
  state: GameState;
  duel: MeleeDuelState;
  onCancelMeleePreview: () => void;
  onConfirmLockMelee: () => void;
  onRollMeleeAttacker: () => void;
  onRollMeleeDefender: () => void;
  onPlayerChooseMeleeDie: (dieId: string, action: 'strike' | 'parry') => void;
  onAutoFinishMelee: () => void;
  onCloseFinishedMelee: () => void;
  onToggleFastDice?: () => void;
  onQuickActivatePloy?: (ploy: PloyCard) => void;
  onFlipNobzEngageAndRileMelee?: (
    side: 'attacker' | 'defender',
    flipToEngage: boolean,
    gainRiled: boolean
  ) => void;
  onToggleMeleeRiledEffect?: (
    side: 'attacker' | 'defender',
    mode: 'strike_d3' | 'ignore_1d6'
  ) => void;
  onTriggerLuckyGrotMelee?: (side: 'attacker' | 'defender') => void;
}

export const MeleeModal: React.FC<MeleeModalProps> = ({
  state,
  duel,
  onCancelMeleePreview,
  onConfirmLockMelee,
  onRollMeleeAttacker,
  onRollMeleeDefender,
  onPlayerChooseMeleeDie,
  onAutoFinishMelee,
  onCloseFinishedMelee,
  onToggleFastDice,
  onQuickActivatePloy,
  onFlipNobzEngageAndRileMelee,
  onToggleMeleeRiledEffect,
  onTriggerLuckyGrotMelee,
}) => {
  const [atkAnimDone, setAtkAnimDone] = useState(false);
  const [defAnimDone, setDefAnimDone] = useState(false);

  useEffect(() => {
    if (duel.attackerRawRolls.length > 0 && duel.stage === 'roll_defender') {
      sfx.playDiceClatter(duel.attackerRawRolls.length);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel.attackerId, duel.defenderId]);

  const attacker = state.operatives.find((o) => o.uid === duel.attackerId);
  const defender = state.operatives.find((o) => o.uid === duel.defenderId);

  const activeOp = duel.activeTurn === 'attacker' ? attacker : defender;
  const isAiStep =
    duel.stage === 'duel' &&
    defAnimDone &&
    !duel.finished &&
    state.mode === 'pve' &&
    activeOp?.side === 'enemy';

  useEffect(() => {
    if (!isAiStep || !duel.coachRecommendation) return;
    const timer = setTimeout(() => {
      const pool =
        duel.activeTurn === 'attacker' ? duel.attackerPool : duel.defenderPool;
      const oppPool =
        duel.activeTurn === 'attacker' ? duel.defenderPool : duel.attackerPool;
      const rec = duel.coachRecommendation!;
      const die = pool.find((d) => d.id === rec.dieId) || pool[0];
      if (!die) return;
      const oppWeapon =
        duel.activeTurn === 'attacker' ? duel.defenderWeapon : duel.attackerWeapon;
      let act = rec.action;
      if (
        act === 'parry' &&
        (duel.duffUpActive ||
          oppPool.length === 0 ||
          (die.status === 'normal' &&
            (oppWeapon.rules.includes('brutal') ||
              !oppPool.some((od) => od.status === 'normal'))))
      ) {
        act = 'strike';
      }
      onPlayerChooseMeleeDie(die.id, act);
    }, 560);
    return () => clearTimeout(timer);
  }, [isAiStep, duel, onPlayerChooseMeleeDie]);

  if (!attacker || !defender) return null;

  const humanSide =
    state.mode === 'pvp'
      ? state.activeTurnSide
      : state.mode === 'online_pvp'
      ? state.onlineRole
      : 'player';
  const humanTeam = humanSide === 'enemy' ? state.enemy : state.player;
  const humanAllPloys = getCombinedPloysForRoster(humanTeam.roster.ploys);
  const humanFirefightPloys = humanAllPloys.filter(
    (p) => p.type === 'firefight'
  );
  const humanActiveAllPloys = humanAllPloys.filter((p) =>
    humanTeam.activePloys.includes(p.id)
  );

  const canHumanControlAtk =
    state.mode === 'online_pvp'
      ? state.onlineRole === attacker.side
      : attacker.side === 'player' || state.mode !== 'pve';
  const canHumanControlDef =
    state.mode === 'online_pvp'
      ? state.onlineRole === defender.side
      : defender.side === 'player' || state.mode !== 'pve';

  const canParryWith = (die: RolledDie, isAtkSide: boolean): boolean => {
    if (duel.duffUpActive) return false;
    const oppPool = isAtkSide ? duel.defenderPool : duel.attackerPool;
    const oppWeapon = isAtkSide ? duel.defenderWeapon : duel.attackerWeapon;
    if (oppPool.length === 0) return false;
    if (die.status === 'crit') return true;
    if (oppWeapon.rules.includes('brutal')) return false;
    return oppPool.some((od) => od.status === 'normal');
  };

  const stepNum =
    duel.stage === 'confirm_target'
      ? 1
      : duel.stage === 'roll_attacker'
      ? 2
      : duel.stage === 'roll_defender'
      ? 3
      : 4;

  const luckyGrotAtkReady =
    Boolean(onTriggerLuckyGrotMelee) &&
    canHumanControlAtk &&
    isNobzGrot(attacker) &&
    duel.stage === 'roll_defender' &&
    atkAnimDone &&
    !duel.luckyGrotUsedAtk &&
    duel.attackerRawRolls.some((d) => d.status === 'fail');

  const luckyGrotDefReady =
    Boolean(onTriggerLuckyGrotMelee) &&
    canHumanControlDef &&
    isNobzGrot(defender) &&
    duel.stage === 'duel' &&
    defAnimDone &&
    !duel.luckyGrotUsedDef &&
    !duel.finished &&
    duel.defenderRawRolls.some((d) => d.status === 'fail');

  const atkCanSpendRiled =
    canHumanControlAtk &&
    isNonGrotNob(attacker) &&
    attacker.order === 'engage' &&
    Boolean(duel.attackerStartedWithRiled) &&
    !duel.attackerSpentRiled;

  const defCanSpendRiled =
    canHumanControlDef &&
    isNonGrotNob(defender) &&
    defender.order === 'engage' &&
    Boolean(duel.defenderStartedWithRiled) &&
    !duel.defenderSpentRiled;

  const showAtkCollectRiled =
    Boolean(onFlipNobzEngageAndRileMelee) &&
    canHumanControlAtk &&
    isNonGrotNob(attacker) &&
    (duel.stage === 'confirm_target' || duel.stage === 'roll_attacker') &&
    (attacker.order === 'conceal' || (attacker.riledTokens ?? 0) < 1);

  const showDefCollectRiled =
    Boolean(onFlipNobzEngageAndRileMelee) &&
    canHumanControlDef &&
    isNonGrotNob(defender) &&
    duel.stage === 'roll_defender' &&
    (defender.order === 'conceal' || (defender.riledTokens ?? 0) < 1);

  const atkSkinId =
    attacker.side === 'player'
      ? state.cosmetics?.playerSkinId
      : state.cosmetics?.enemySkinId;
  const defSkinId =
    defender.side === 'player'
      ? state.cosmetics?.playerSkinId
      : state.cosmetics?.enemySkinId;
  const atkVfxId =
    attacker.side === 'player'
      ? state.cosmetics?.playerVfxId
      : state.cosmetics?.enemyVfxId;
  const defVfxId =
    defender.side === 'player'
      ? state.cosmetics?.playerVfxId
      : state.cosmetics?.enemyVfxId;

  return (
    <div className="kt-modal-backdrop">
      <div
        className="kt-parchment-modal combat-modal"
        role="dialog"
        aria-label="近战拼刀分步投骰"
      >
        <div className="kt-crimson-banner" style={{ paddingRight: 14 }}>
          <span className="kt-rivet-dot" />
          <span>⚔️ 近战交替拼刀 · FIGHT DUEL</span>
          {onToggleFastDice && (
            <button
              type="button"
              className={`fast-dice-toggle-pill ${state.fastDiceMode ? 'on' : ''}`}
              onClick={onToggleFastDice}
              title="开启后锁定目标即一步同投主攻与迎战双骰池，直接进入劈砍格挡"
            >
              {state.fastDiceMode ? '⚡ 快投拼刀: 开' : '🎲 标准分步投骰'}
            </button>
          )}
        </div>

        <div className="combat-step-stepper">
          <span className={`step-pill ${stepNum >= 1 ? 'on' : ''} ${stepNum === 1 ? 'cur' : ''}`}>
            ① 确认与预估
          </span>
          <span className={`step-pill ${stepNum >= 2 ? 'on' : ''} ${stepNum === 2 ? 'cur' : ''}`}>
            ② 主攻投骰
          </span>
          <span className={`step-pill ${stepNum >= 3 ? 'on' : ''} ${stepNum === 3 ? 'cur' : ''}`}>
            ③ 迎战投骰
          </span>
          <span className={`step-pill ${stepNum >= 4 ? 'on' : ''} ${stepNum === 4 ? 'cur' : ''}`}>
            ④ 劈砍格挡
          </span>
        </div>

        {/* Inline Multi-Ploy Quick Cast Bar inside Melee Modal */}
        {onQuickActivatePloy &&
          (duel.stage === 'confirm_target' ||
            duel.stage === 'roll_defender' ||
            (duel.stage === 'duel' && !duel.finished)) && (
            <div className="combat-inline-ploy-bar">
              <span className="combat-ploy-bar-label">
                🏳️ 团策叠加 ({humanTeam.cp} CP)：
              </span>
              {humanActiveAllPloys.map((ap) => (
                <span key={ap.id} className="combat-ploy-active-chip">
                  ✅ {ap.name}
                </span>
              ))}
              {humanFirefightPloys
                .filter((fp) => !humanTeam.activePloys.includes(fp.id))
                .map((fp) => {
                  const isLuckyGrot = fp.id === 'ploy_nobz_lucky_grot';
                  if (isLuckyGrot && !luckyGrotAtkReady && !luckyGrotDefReady) {
                    return null;
                  }
                  if (
                    fp.id === 'ploy_nobz_up_for_a_scrap' ||
                    fp.id === 'ploy_nobz_ere_we_go' ||
                    fp.id === 'ploy_univ_suppress' ||
                    fp.id === 'ploy_univ_suppress_fire'
                  ) {
                    return null;
                  }
                  const shortHint =
                    fp.id === 'ploy_nobz_duff_up'
                      ? '禁双方格挡'
                      : fp.id === 'ploy_nobz_lucky_grot'
                      ? '改1骰为最高'
                      : fp.id === 'ploy_univ_go_to_ground'
                      ? '切隐蔽+遮蔽'
                      : '';
                  return (
                    <button
                      key={fp.id}
                      type="button"
                      className="combat-ploy-cast-chip"
                      disabled={humanTeam.cp < fp.cpCost}
                      title={fp.description}
                      onClick={() => {
                        sfx.playStormOrBuff();
                        if (isLuckyGrot && onTriggerLuckyGrotMelee) {
                          onTriggerLuckyGrotMelee(
                            luckyGrotDefReady ? 'defender' : 'attacker'
                          );
                        } else {
                          onQuickActivatePloy(fp);
                        }
                      }}
                    >
                      + {fp.name}
                      {shortHint ? `(${shortHint})` : ''} · {fp.cpCost}CP
                    </button>
                  );
                })}
            </div>
          )}

        {duel.duffUpActive && (
          <div className="combat-inline-ploy-bar" style={{ background: '#4a1212', borderColor: '#ef4444' }}>
            <span className="combat-ploy-bar-label" style={{ color: '#fecaca' }}>
              💢「照脸猛揍 Duff Up」生效中：本次肉搏序列双方均禁止【格挡 Parry】！
            </span>
          </div>
        )}

        {(showAtkCollectRiled ||
          showDefCollectRiled ||
          (duel.stage === 'duel' && !duel.finished && (atkCanSpendRiled || defCanSpendRiled))) && (
          <div className="combat-inline-ploy-bar" style={{ background: '#3b1512', borderColor: '#f59e0b' }}>
            <span className="combat-ploy-bar-label" style={{ color: '#fde68a' }}>
              😡 强者为王 (Riled)：
            </span>
            {showAtkCollectRiled && (
              <button
                type="button"
                className="combat-ploy-cast-chip"
                onClick={() =>
                  onFlipNobzEngageAndRileMelee!(
                    'attacker',
                    attacker.order === 'conceal',
                    (attacker.riledTokens ?? 0) < 1
                  )
                }
              >
                {attacker.order === 'conceal' ? '⚔️ 主攻转交战' : ''}
                {(attacker.riledTokens ?? 0) < 1 ? ' + 😡获得激怒' : ''}
              </button>
            )}
            {showDefCollectRiled && (
              <button
                type="button"
                className="combat-ploy-cast-chip"
                onClick={() =>
                  onFlipNobzEngageAndRileMelee!(
                    'defender',
                    defender.order === 'conceal',
                    (defender.riledTokens ?? 0) < 1
                  )
                }
              >
                {defender.order === 'conceal' ? '⚔️ 迎战转交战' : ''}
                {(defender.riledTokens ?? 0) < 1 ? ' + 😡获得激怒' : ''}
              </button>
            )}
            {duel.stage === 'duel' && !duel.finished && onToggleMeleeRiledEffect && atkCanSpendRiled && (
              <>
                <button
                  type="button"
                  className="combat-ploy-cast-chip"
                  style={duel.attackerRiledStrikeArmed ? { background: '#b45309', color: '#fff' } : undefined}
                  onClick={() => onToggleMeleeRiledEffect('attacker', 'strike_d3')}
                >
                  {duel.attackerRiledStrikeArmed ? '✅ 已蓄力: 劈砍+1D3伤' : '😡 下次劈砍消耗激怒 +1D3 伤'}
                </button>
                <button
                  type="button"
                  className="combat-ploy-cast-chip"
                  style={duel.attackerRiledIgnoreEnabled ? { background: '#b45309', color: '#fff' } : undefined}
                  onClick={() => onToggleMeleeRiledEffect('attacker', 'ignore_1d6')}
                >
                  {duel.attackerRiledIgnoreEnabled ? '✅ 已开启: 受普通伤1D6免伤' : '🛡️ 受普通击打时激怒投1D6免伤'}
                </button>
              </>
            )}
            {duel.stage === 'duel' && !duel.finished && onToggleMeleeRiledEffect && defCanSpendRiled && (
              <>
                <button
                  type="button"
                  className="combat-ploy-cast-chip"
                  style={duel.defenderRiledStrikeArmed ? { background: '#b45309', color: '#fff' } : undefined}
                  onClick={() => onToggleMeleeRiledEffect('defender', 'strike_d3')}
                >
                  {duel.defenderRiledStrikeArmed ? '✅ 迎战劈砍+1D3伤' : '😡 迎战劈砍消耗激怒 +1D3 伤'}
                </button>
                <button
                  type="button"
                  className="combat-ploy-cast-chip"
                  style={duel.defenderRiledIgnoreEnabled ? { background: '#b45309', color: '#fff' } : undefined}
                  onClick={() => onToggleMeleeRiledEffect('defender', 'ignore_1d6')}
                >
                  {duel.defenderRiledIgnoreEnabled ? '✅ 已开启: 受普通伤1D6免伤' : '🛡️ 受普通击打时激怒投1D6免伤'}
                </button>
              </>
            )}
          </div>
        )}

        {/* Fighters + Live Duel HP */}
        <div className="combat-vs-row">
          <div className="combat-fighter-card">
            <img
              src={getOperativeDataUrl(attacker.template, true, atkSkinId)}
              alt={attacker.template.shortName}
              className="kt-pixel-img combat-avatar"
            />
            <div>
              <div className="fighter-name">
                {attacker.template.shortName} (主攻)
              </div>
              <div className="fighter-wep">
                {duel.attackerWeapon.name} ({duel.atkExpectedDice}骰 {duel.atkExpectedHit}+)
              </div>
              <div className="duel-hp-pill">
                ❤️ HP {duel.attackerHp} / {attacker.maxHp}
              </div>
            </div>
          </div>

          <div className="combat-vs-badge">⚔️</div>

          <div className="combat-fighter-card right">
            <div>
              <div className="fighter-name">
                {defender.template.shortName} (迎战)
              </div>
              <div className="fighter-wep">
                {duel.defenderWeapon.name} ({duel.defExpectedDice}骰 {duel.defExpectedHit}+)
              </div>
              <div className="duel-hp-pill">
                ❤️ HP {duel.defenderHp} / {defender.maxHp}
              </div>
            </div>
            <img
              src={getOperativeDataUrl(defender.template, true, defSkinId)}
              alt={defender.template.shortName}
              className="kt-pixel-img combat-avatar"
            />
          </div>
        </div>

        {duel.stage === 'confirm_target' && duel.previewModifiers.length > 0 && (
          <div className="combat-notes-list">
            {duel.previewModifiers.map((m, i) => (
              <div key={i} className="combat-note-item">
                {m}
              </div>
            ))}
          </div>
        )}

        {/* STAGES 1..3: ANIMATED PIXEL DICE ROLLING TRAYS */}
        {duel.stage !== 'duel' || !defAnimDone ? (
          <>
            <div
              className={`dice-tray-box ${
                duel.stage === 'roll_attacker' ? 'active-duel-turn' : ''
              }`}
            >
              <div className="dice-tray-header">
                <span>
                  🗡️ 主攻方骰池 ({attacker.template.shortName} · 预计 {duel.atkExpectedDice} 颗 · 伤
                  {duel.attackerWeapon.dmgNormal}/{duel.attackerWeapon.dmgCrit})
                </span>
              </div>
              <AnimatedDiceRow
                dice={duel.attackerRawRolls}
                expectedCount={duel.atkExpectedDice}
                rollTriggerKey={`matk_${duel.attackerRawRolls.length}_${duel.attackerId}`}
                diceSkinId={atkVfxId}
                onAnimationComplete={() => setAtkAnimDone(true)}
              />
            </div>

            <div
              className={`dice-tray-box ${
                duel.stage === 'roll_defender' && atkAnimDone ? 'active-duel-turn' : ''
              }`}
            >
              <div className="dice-tray-header">
                <span>
                  🛡️ 迎战方骰池 ({defender.template.shortName} · 预计 {duel.defExpectedDice} 颗 · 伤
                  {duel.defenderWeapon.dmgNormal}/{duel.defenderWeapon.dmgCrit})
                </span>
              </div>
              <AnimatedDiceRow
                dice={duel.defenderRawRolls}
                expectedCount={duel.defExpectedDice}
                rollTriggerKey={`mdef_${duel.defenderRawRolls.length}_${duel.defenderId}`}
                diceSkinId={defVfxId}
                onAnimationComplete={() => setDefAnimDone(true)}
              />
            </div>
          </>
        ) : (
          /* STAGE 4: INTERACTIVE STRIKE / PARRY DUEL */
          <>
            {!duel.finished &&
              state.coachMode &&
              duel.coachRecommendation &&
              !isAiStep && (
                <div className="melee-coach-banner">
                  {duel.coachRecommendation.reason}
                </div>
              )}

            <div
              className={`dice-tray-box ${
                !duel.finished && duel.activeTurn === 'attacker'
                  ? 'active-duel-turn'
                  : ''
              }`}
            >
              <div className="dice-tray-header">
                <span>
                  🗡️ {attacker.template.shortName} 有效命中池 (伤{' '}
                  {duel.attackerWeapon.dmgNormal}/{duel.attackerWeapon.dmgCrit})
                </span>
                {!duel.finished && duel.activeTurn === 'attacker' && (
                  <span className="turn-badge">
                    {isAiStep ? 'AI 正在出招...' : '当前出招！'}
                  </span>
                )}
              </div>
              <div className="melee-dice-list">
                {duel.attackerPool.length === 0 ? (
                  <span className="empty-pool-text">无剩余可用命中骰</span>
                ) : (
                  duel.attackerPool.map((d) => {
                    const interactive =
                      !duel.finished &&
                      duel.activeTurn === 'attacker' &&
                      !isAiStep;
                    const parryOk = canParryWith(d, true);
                    const parryReason = duel.duffUpActive
                      ? '💢禁格挡'
                      : duel.defenderPool.length === 0
                      ? '无敌骰可挡'
                      : d.status !== 'crit' && duel.defenderWeapon.rules.includes('brutal')
                      ? '🚫残暴禁普挡'
                      : !parryOk
                      ? '🚫需暴击挡'
                      : '🛡️格挡';
                    const isRec = duel.coachRecommendation?.dieId === d.id;
                    return (
                      <div
                        key={d.id}
                        className={`melee-die-card ${
                          d.status === 'crit' ? 'crit' : 'normal'
                        } ${isRec && interactive ? 'rec-glow' : ''}`}
                      >
                        <div className="melee-die-top">
                          <strong>{d.value}</strong> ·{' '}
                          {d.status === 'crit' ? '💥暴击' : '✓命中'}
                        </div>
                        {interactive && (
                          <div className="melee-die-btns">
                            <button
                              type="button"
                              className="btn-strike"
                              onClick={() =>
                                onPlayerChooseMeleeDie(d.id, 'strike')
                              }
                            >
                              ⚔️劈砍
                            </button>
                            <button
                              type="button"
                              className="btn-parry"
                              disabled={!parryOk}
                              title={
                                parryOk
                                  ? '消耗该骰挑飞对手 1 颗命中骰'
                                  : `无法格挡：${parryReason}`
                              }
                              onClick={() =>
                                onPlayerChooseMeleeDie(d.id, 'parry')
                              }
                            >
                              {parryOk ? '🛡️格挡' : parryReason}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div
              className={`dice-tray-box ${
                !duel.finished && duel.activeTurn === 'defender'
                  ? 'active-duel-turn'
                  : ''
              }`}
            >
              <div className="dice-tray-header">
                <span>
                  🛡️ {defender.template.shortName} 迎战命中池 (伤{' '}
                  {duel.defenderWeapon.dmgNormal}/{duel.defenderWeapon.dmgCrit})
                </span>
                {!duel.finished && duel.activeTurn === 'defender' && (
                  <span className="turn-badge">
                    {isAiStep ? 'AI 正在招架/反击...' : '当前出招！'}
                  </span>
                )}
              </div>
              <div className="melee-dice-list">
                {duel.defenderPool.length === 0 ? (
                  <span className="empty-pool-text">无剩余可用命中骰</span>
                ) : (
                  duel.defenderPool.map((d) => {
                    const interactive =
                      !duel.finished &&
                      duel.activeTurn === 'defender' &&
                      !isAiStep;
                    const parryOk = canParryWith(d, false);
                    const parryReason = duel.duffUpActive
                      ? '💢禁格挡'
                      : duel.attackerPool.length === 0
                      ? '无敌骰可挡'
                      : d.status !== 'crit' && duel.attackerWeapon.rules.includes('brutal')
                      ? '🚫残暴禁普挡'
                      : !parryOk
                      ? '🚫需暴击挡'
                      : '🛡️格挡';
                    return (
                      <div
                        key={d.id}
                        className={`melee-die-card ${
                          d.status === 'crit' ? 'crit' : 'normal'
                        }`}
                      >
                        <div className="melee-die-top">
                          <strong>{d.value}</strong> ·{' '}
                          {d.status === 'crit' ? '💥暴击' : '✓命中'}
                        </div>
                        {interactive && (
                          <div className="melee-die-btns">
                            <button
                              type="button"
                              className="btn-strike"
                              onClick={() =>
                                onPlayerChooseMeleeDie(d.id, 'strike')
                              }
                            >
                              ⚔️劈砍
                            </button>
                            <button
                              type="button"
                              className="btn-parry"
                              disabled={!parryOk}
                              title={
                                parryOk
                                  ? '消耗该骰挑飞对手 1 颗命中骰'
                                  : `无法格挡：${parryReason}`
                              }
                              onClick={() =>
                                onPlayerChooseMeleeDie(d.id, 'parry')
                              }
                            >
                              {parryOk ? '🛡️格挡' : parryReason}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="duel-log-box">
              {duel.log.slice(-4).map((line, idx) => (
                <div key={idx} className="duel-log-line">
                  {line}
                </div>
              ))}
            </div>
          </>
        )}

        {/* FOOTER STAGE BUTTONS */}
        <div className="duel-footer-actions">
          {duel.stage === 'confirm_target' && (
            <div className="stage-btn-pair">
              <button
                id="cancel-melee-preview-btn"
                type="button"
                className="cream-rivet-btn cancel-half-btn"
                onClick={onCancelMeleePreview}
              >
                ↩ 取消近战
              </button>
              <button
                id="confirm-lock-melee-btn"
                type="button"
                className="kt-yellow-cta"
                onClick={() => {
                  sfx.playClick();
                  onConfirmLockMelee();
                }}
              >
                <span>⚔️ 确认发起近战！(消耗 1 AP)</span>
              </button>
            </div>
          )}

          {duel.stage === 'roll_attacker' && (
            <button
              id="roll-melee-attacker-btn"
              type="button"
              className="kt-yellow-cta"
              onClick={() => {
                setAtkAnimDone(false);
                sfx.playDiceClatter(duel.atkExpectedDice);
                onRollMeleeAttacker();
              }}
            >
              <span>🎲 手动投掷主攻近战骰 ({duel.atkExpectedDice} 颗)！</span>
            </button>
          )}

          {duel.stage === 'roll_defender' && (
            <button
              id="roll-melee-defender-btn"
              type="button"
              className="kt-yellow-cta"
              disabled={!atkAnimDone}
              onClick={() => {
                setDefAnimDone(false);
                sfx.playDiceClatter(duel.defExpectedDice);
                onRollMeleeDefender();
              }}
            >
              <span>
                {!atkAnimDone
                  ? '🎲 主攻骰翻滚中...'
                  : defender.side === 'player'
                  ? `🛡️ 手动投掷我方迎战骰 (${duel.defExpectedDice} 颗)！`
                  : `🎲 投掷迎战方近战骰 (${duel.defExpectedDice} 颗)！`}
              </span>
            </button>
          )}

          {duel.stage === 'duel' && !defAnimDone && (
            <button type="button" className="kt-yellow-cta" disabled>
              <span>🎲 迎战骰翻滚中...</span>
            </button>
          )}

          {duel.stage === 'duel' && defAnimDone && !duel.finished && (
            <button
              id="auto-finish-melee-btn"
              type="button"
              className="kt-secondary-cta"
              onClick={onAutoFinishMelee}
            >
              ⚡ 按教练最优解自动拼完剩余骰
            </button>
          )}

          {duel.stage === 'duel' && defAnimDone && duel.finished && (
            <button
              id="finish-melee-btn"
              type="button"
              className="kt-yellow-cta"
              onClick={onCloseFinishedMelee}
            >
              <span>⚡ 确认结算近战伤害</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
