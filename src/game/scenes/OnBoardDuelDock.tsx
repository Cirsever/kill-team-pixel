import React, { useEffect, useRef, useState } from 'react';
import type {
  GameState,
  MeleeDuelState,
  PloyCard,
  RolledDie,
  ShootingResolutionState,
  WeaponProfile,
} from '../../types/game';
import { sfx } from '../../engine/sfx';
import { getOperativeDataUrl } from '../../renderer/pixelSprites';
import { getCombinedPloysForRoster } from '../../data/tactics';
import { isNobzGrot, isNonGrotNob } from '../../engine/combat';
import {
  evaluateMeleeDecisionStep,
  evaluateShootingDecisionStep,
} from '../smartCombatDice';
import { AnimatedDiceRow } from '../../components/PixelDiceRoller';
import {
  type KtGlossaryEntry,
  getRangeRuleGlossaryEntry,
  getWeaponRuleGlossaryEntry,
  stripLeadingEmojiNoise,
} from '../../data/ktGlossary';
import { KtRuleFocusCard } from '../../components/KtDatacardSystem';
import '../../components/kt-datacard.css';

let preferredSmartDiceMode = true;

function buildWeaponRuleEntries(weapon: WeaponProfile): KtGlossaryEntry[] {
  const entries: KtGlossaryEntry[] = [];
  if (
    weapon.type === 'ranged' &&
    typeof weapon.range === 'number' &&
    weapon.range > 0
  ) {
    entries.push(getRangeRuleGlossaryEntry(weapon.range));
  }
  for (const ruleKey of weapon.rules) {
    const entry = getWeaponRuleGlossaryEntry(ruleKey);
    if (entry) {
      entries.push(entry);
    }
  }
  return entries;
}

function describeRolledDieOutcome(die: RolledDie): string {
  if (die.status === 'crit') return `${die.value} 暴击`;
  if (die.status === 'normal') return `${die.value} 成功`;
  if (die.status === 'discarded') return `${die.value} 遮蔽弃`;
  return `${die.value} 未中`;
}

export interface OnBoardShootingDockProps {
  state: GameState;
  seq: ShootingResolutionState;
  embedded?: boolean;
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
  onVisualBurst?: (kind: 'fire' | 'impact', isCrit: boolean) => void;
}

export interface OnBoardMeleeDockProps {
  state: GameState;
  duel: MeleeDuelState;
  embedded?: boolean;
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
  onVisualBurst?: (kind: 'strike' | 'parry', isCrit: boolean) => void;
}

/**
 * Compact scoped CSS so pixel D6 dice inside the bottom duel dock render
 * crisply within the 72px dice clash arena without altering global modal styles.
 */
const DOCK_SCOPED_CSS = `
.onboard-duel-dock {
  position: fixed;
  left: 50%;
  bottom: calc(8px + var(--kt-safe-bottom, 0px));
  transform: translateX(-50%);
  width: min(96vw, 720px);
  max-height: min(56vh, 360px);
  max-height: min(56dvh, 360px);
  z-index: 820;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 9px 8px;
  border-radius: 14px;
  background: linear-gradient(180deg, rgba(16, 22, 33, 0.985) 0%, rgba(11, 16, 26, 0.992) 100%);
  border: 2px solid #d97706;
  box-shadow: 0 -4px 24px rgba(0, 0, 0, 0.68), 0 0 0 1px rgba(251, 191, 36, 0.25);
  color: #f1f5f9;
  --ktcn-surface: #0f1726;
  --ktcn-surface-alt: #131d30;
  --ktcn-ink: #f1f5f9;
  --ktcn-ink-muted: #cbd5e1;
  --ktcn-ink-subtle: #94a3b8;
  --ktcn-border: rgba(148, 163, 184, 0.32);
  --ktcn-hairline: rgba(148, 163, 184, 0.18);
  --ktcn-accent: #38bdf8;
  --ktcn-accent-hover: #7dd3fc;
  --ktcn-accent-border: #38bdf8;
  --ktcn-accent-soft-bg: rgba(56, 189, 248, 0.16);
  --ktcn-accent-soft-ink: #7dd3fc;
  --ktcn-focus-bg: #0c1929;
  pointer-events: auto;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  box-sizing: border-box;
}
[data-kt-ui="arcade"] .onboard-duel-dock,
:root:not([data-ui-theme="glass"]) .onboard-duel-dock {
  background: linear-gradient(180deg, rgba(22, 28, 40, 0.985) 0%, rgba(11, 16, 26, 0.992) 100%);
  border: 2px solid #d97706;
  box-shadow: 0 -6px 26px rgba(0, 0, 0, 0.68), 0 0 0 1px rgba(251, 191, 36, 0.3);
}
.onboard-duel-dock.is-embedded,
[data-kt-ui="arcade"] .onboard-duel-dock.is-embedded,
:root:not([data-ui-theme="glass"]) .onboard-duel-dock.is-embedded {
  position: static;
  left: auto;
  bottom: auto;
  transform: none;
  z-index: 2;
  width: 100%;
  max-height: none;
  box-shadow: none;
  border-width: 1px;
  border-color: rgba(56, 189, 248, 0.38);
  background: rgba(15, 23, 38, 0.96);
}
.onboard-duel-dock.is-embedded .duel-vs-header {
  max-height: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.onboard-duel-dock.is-embedded .duel-center-badge {
  order: 1;
  flex: 1 1 auto;
  flex-direction: row;
  justify-content: flex-start;
  gap: 6px;
  padding: 3px 7px;
}
.onboard-duel-dock.is-embedded .duel-header-tools {
  order: 2;
  margin-left: auto;
}
.onboard-duel-dock.is-embedded .duel-fighter-pill {
  order: 3;
  flex: 1 1 calc(50% - 3px);
  min-width: 118px;
  align-items: flex-start;
  padding: 4px 5px;
  border-radius: 6px;
  background: rgba(11, 17, 27, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.16);
}
.onboard-duel-dock.is-embedded .duel-fighter-pill.right {
  order: 4;
}
.onboard-duel-dock.is-embedded .duel-avatar {
  width: 24px;
  height: 24px;
}
.onboard-duel-dock.is-embedded .duel-fighter-name {
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
  word-break: break-word;
  line-height: 1.22;
}
.onboard-duel-dock.is-embedded .duel-hp-track {
  width: 100%;
  max-width: 72px;
}
.onboard-duel-dock .duel-smart-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 6px;
  background: rgba(14, 116, 144, 0.22);
  border: 1px solid rgba(56, 189, 248, 0.42);
  color: #bae6fd;
  font-size: 10.5px;
  font-weight: 800;
  line-height: 1.3;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-smart-status-bar.is-decision {
  background: rgba(180, 83, 9, 0.28);
  border-color: rgba(251, 191, 36, 0.55);
  color: #fef3c7;
}
.onboard-duel-dock .duel-reroll-result-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 7px;
  background: linear-gradient(90deg, rgba(14, 116, 144, 0.34) 0%, rgba(180, 83, 9, 0.28) 100%);
  border: 1px solid rgba(56, 189, 248, 0.65);
  box-shadow: inset 0 0 0 1px rgba(251, 191, 36, 0.22);
  color: #e0f2fe;
  font-size: 11px;
  font-weight: 800;
  line-height: 1.3;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-reroll-result-banner.is-rolling {
  border-color: rgba(251, 191, 36, 0.72);
  color: #fef3c7;
}
.onboard-duel-dock .px-d6-cube.is-rerolled-result {
  border-color: #38bdf8;
  box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.75), 0 0 12px rgba(251, 191, 36, 0.55);
}
.onboard-duel-dock .px-d6-wrap.variant-crit .px-d6-cube.is-rerolled-result {
  border-color: #fbbf24;
  box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.88), 0 0 14px rgba(251, 191, 36, 0.68);
}
.onboard-duel-dock .px-d6-wrap.is-rerolled-result .px-d6-caption {
  color: #7dd3fc;
}
.onboard-duel-dock .duel-weapon-rules-row {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 3px 10px;
  padding: 3px 7px;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(71, 85, 105, 0.48);
  font-size: 11px;
  line-height: 1.4;
  color: #cbd5e1;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-weapon-rules-group {
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 1px;
}
.onboard-duel-dock .duel-weapon-rules-label {
  font-size: 10px;
  font-weight: 700;
  color: #94a3b8;
  margin-right: 4px;
  white-space: nowrap;
}
.onboard-duel-dock .duel-rule-focus-card,
.onboard-duel-dock .ktcn-rule-focus-card {
  margin: 2px 0;
  padding: 6px 9px;
  font-size: 11.5px;
  line-height: 1.38;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-rule-focus-card .ktcn-rule-focus-topbar,
.onboard-duel-dock .ktcn-rule-focus-card .ktcn-rule-focus-topbar {
  margin-bottom: 2px;
}
.onboard-duel-dock .duel-rule-focus-card .ktcn-rule-focus-title-row,
.onboard-duel-dock .ktcn-rule-focus-card .ktcn-rule-focus-title-row {
  margin-bottom: 2px;
}
.onboard-duel-dock .duel-rule-focus-card .ktcn-rule-focus-title-zh,
.onboard-duel-dock .ktcn-rule-focus-card .ktcn-rule-focus-title-zh {
  font-size: 12.5px;
}
.onboard-duel-dock .duel-rule-focus-card .ktcn-rule-focus-body,
.onboard-duel-dock .ktcn-rule-focus-card .ktcn-rule-focus-body {
  font-size: 11.5px;
  line-height: 1.38;
}
.onboard-duel-dock .duel-rule-focus-card .ktcn-rule-focus-detail,
.onboard-duel-dock .ktcn-rule-focus-card .ktcn-rule-focus-detail {
  margin-top: 3px;
  padding-top: 3px;
  font-size: 10.5px;
  line-height: 1.35;
}
.onboard-duel-dock .duel-vs-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 34px;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-fighter-pill {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex: 1 1 0;
}
.onboard-duel-dock .duel-fighter-pill.right {
  justify-content: flex-end;
  text-align: right;
}
.onboard-duel-dock .duel-header-tools {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-full-label {
  display: inline;
}
.onboard-duel-dock .duel-short-label {
  display: none;
}
.onboard-duel-dock .duel-avatar {
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  border-radius: 6px;
  background: rgba(30, 41, 59, 0.88);
  border: 1px solid rgba(148, 163, 184, 0.4);
  object-fit: contain;
}
.onboard-duel-dock .duel-fighter-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.15;
}
.onboard-duel-dock .duel-fighter-name {
  font-size: 11px;
  font-weight: 800;
  color: #f8fafc;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.onboard-duel-dock .duel-fighter-sub {
  font-size: 10px;
  color: #cbd5e1;
  white-space: normal;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.2;
}
.onboard-duel-dock .duel-center-badge {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 8px;
  background: rgba(30, 41, 59, 0.88);
  border: 1px solid rgba(251, 191, 36, 0.42);
  line-height: 1.15;
}
.onboard-duel-dock .duel-center-title {
  font-size: 10px;
  font-weight: 900;
  color: #fde68a;
  letter-spacing: 0.02em;
  white-space: nowrap;
}
.onboard-duel-dock .duel-center-dmg {
  font-size: 10px;
  font-weight: 800;
  color: #fda4af;
  white-space: nowrap;
}
.onboard-duel-dock .duel-hp-track {
  width: 68px;
  height: 4px;
  border-radius: 99px;
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.3);
  overflow: hidden;
  margin-top: 2px;
  margin-left: auto;
}
.onboard-duel-dock .duel-hp-track.left {
  margin-left: 0;
}
.onboard-duel-dock .duel-hp-fill {
  height: 100%;
  transition: width 180ms ease-out;
}
.onboard-duel-dock .duel-mini-icon-btn {
  flex-shrink: 0;
  height: 24px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.45);
  background: rgba(30, 41, 59, 0.9);
  color: #e2e8f0;
  font-size: 10px;
  font-weight: 800;
  cursor: pointer;
  white-space: nowrap;
}
.onboard-duel-dock .duel-mini-icon-btn.on {
  border-color: #f59e0b;
  background: rgba(180, 83, 9, 0.55);
  color: #fef3c7;
}
.onboard-duel-dock .duel-dice-arena {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 6px;
  min-height: 70px;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-tray-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 5px 6px 6px;
  border-radius: 9px;
  background: rgba(15, 23, 42, 0.86);
  border: 1px solid rgba(71, 85, 105, 0.55);
  min-width: 0;
}
.onboard-duel-dock .duel-tray-col.active-turn {
  border-color: #f59e0b;
  box-shadow: inset 0 0 12px rgba(245, 158, 11, 0.16);
}
.onboard-duel-dock .duel-tray-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 3px 4px;
  font-size: 10px;
  font-weight: 800;
  color: #cbd5e1;
}
.onboard-duel-dock .duel-reroll-pill {
  font-size: 9px;
  font-weight: 800;
  color: #fde047;
  background: rgba(161, 98, 7, 0.48);
  border: 1px solid rgba(250, 204, 21, 0.65);
  border-radius: 99px;
  padding: 0 5px;
  white-space: nowrap;
}
.onboard-duel-dock .duel-dice-scroll {
  overflow: visible;
  display: flex;
  align-items: flex-start;
  min-height: 46px;
}
.onboard-duel-dock .px-dice-tray-row,
.onboard-duel-dock .pixel-dice-row {
  flex-wrap: wrap;
  row-gap: 4px;
  column-gap: 4px;
  padding: 2px 0;
}
.onboard-duel-dock .px-d6-wrap {
  min-width: 36px;
  gap: 2px;
}
.onboard-duel-dock .px-d6-cube {
  width: 32px;
  height: 32px;
  border-width: 2px;
  border-radius: 6px;
}
.onboard-duel-dock .px-pip-grid {
  width: 20px;
  height: 20px;
}
.onboard-duel-dock .px-d6-caption {
  font-size: 8.5px;
  font-weight: 800;
  line-height: 1.15;
  color: #e2e8f0;
  white-space: nowrap;
}
.onboard-duel-dock .duel-melee-pool-row {
  display: flex;
  align-items: center;
  row-gap: 4px;
  column-gap: 4px;
  flex-wrap: wrap;
}
.onboard-duel-dock .duel-melee-die-chip {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 5px;
  border-radius: 7px;
  background: rgba(30, 41, 59, 0.92);
  border: 1.5px solid #64748b;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-melee-die-chip.crit {
  border-color: #f59e0b;
  background: rgba(120, 53, 15, 0.45);
}
.onboard-duel-dock .duel-melee-die-chip.rec {
  box-shadow: 0 0 0 1.5px #38bdf8;
}
.onboard-duel-dock .duel-die-val {
  font-size: 12px;
  font-weight: 900;
  color: #f8fafc;
  min-width: 22px;
  text-align: center;
}
.onboard-duel-dock .duel-die-act-btn {
  height: 22px;
  padding: 0 6px;
  border-radius: 5px;
  border: 1px solid transparent;
  font-size: 10px;
  font-weight: 800;
  cursor: pointer;
  white-space: nowrap;
}
.onboard-duel-dock .duel-die-act-btn.strike {
  background: linear-gradient(180deg, #dc2626 0%, #991b1b 100%);
  border-color: #fca5a5;
  color: #fff;
}
.onboard-duel-dock .duel-die-act-btn.parry {
  background: linear-gradient(180deg, #0284c7 0%, #075985 100%);
  border-color: #7dd3fc;
  color: #fff;
}
.onboard-duel-dock .duel-die-act-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  background: #334155;
  border-color: #475569;
  color: #94a3b8;
}
.onboard-duel-dock .duel-tactical-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  min-height: 24px;
  max-height: none;
  overflow: visible;
  padding: 1px 0;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-chip-btn {
  min-height: 24px;
  padding: 2px 8px;
  border-radius: 99px;
  border: 1px solid rgba(251, 191, 36, 0.58);
  background: rgba(120, 53, 15, 0.55);
  color: #fef3c7;
  font-size: 10px;
  font-weight: 800;
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-chip-btn.armed {
  background: #b45309;
  border-color: #fde68a;
  color: #fff;
}
.onboard-duel-dock .duel-chip-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.onboard-duel-dock .duel-chip-tag {
  min-height: 22px;
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 99px;
  background: rgba(30, 41, 59, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.35);
  color: #cbd5e1;
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
  max-width: 100%;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-action-footer {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  flex-shrink: 0;
}
.onboard-duel-dock .duel-cta-primary {
  flex: 1 1 auto;
  height: 38px;
  border-radius: 9px;
  border: 2px solid #fde047;
  background: linear-gradient(180deg, #f59e0b 0%, #b45309 100%);
  color: #111827;
  font-size: 13px;
  font-weight: 900;
  cursor: pointer;
  box-shadow: 0 3px 0 #78350f;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 0 12px;
}
.onboard-duel-dock .duel-cta-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.onboard-duel-dock .duel-cta-secondary {
  height: 38px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1.5px solid rgba(148, 163, 184, 0.55);
  background: rgba(30, 41, 59, 0.92);
  color: #e2e8f0;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}
@media (max-width: 480px) {
  .onboard-duel-dock {
    width: min(97vw, 720px);
    padding: 6px 7px 7px;
    gap: 5px;
  }
  .onboard-duel-dock.is-embedded {
    width: 100%;
  }
  .onboard-duel-dock .duel-vs-header {
    gap: 4px;
  }
  .onboard-duel-dock .duel-fighter-pill {
    gap: 4px;
  }
  .onboard-duel-dock .duel-header-tools {
    gap: 3px;
  }
  .onboard-duel-dock .duel-full-label {
    display: none;
  }
  .onboard-duel-dock .duel-short-label {
    display: inline;
  }
  .onboard-duel-dock .duel-avatar {
    width: 24px;
    height: 24px;
    border-radius: 5px;
  }
  .onboard-duel-dock .duel-fighter-name {
    font-size: 10.5px;
  }
  .onboard-duel-dock .duel-fighter-sub {
    font-size: 9px;
    line-height: 1.18;
  }
  .onboard-duel-dock .duel-hp-track {
    width: 50px;
    height: 3.5px;
  }
  .onboard-duel-dock .duel-center-badge {
    padding: 2px 5px;
    border-radius: 6px;
  }
  .onboard-duel-dock .duel-center-title {
    font-size: 9.5px;
  }
  .onboard-duel-dock .duel-center-dmg {
    font-size: 9px;
  }
  .onboard-duel-dock .duel-mini-icon-btn {
    height: 22px;
    padding: 0 4px;
    font-size: 9.5px;
    min-width: 22px;
  }
  .onboard-duel-dock .duel-dice-arena {
    gap: 4px;
    min-height: 62px;
  }
  .onboard-duel-dock .duel-tray-col {
    padding: 4px 5px 5px;
    gap: 3px;
  }
  .onboard-duel-dock .duel-tray-head {
    font-size: 9.5px;
  }
  .onboard-duel-dock .duel-dice-scroll {
    min-height: 42px;
  }
  .onboard-duel-dock .px-dice-tray-row,
  .onboard-duel-dock .pixel-dice-row {
    flex-wrap: wrap;
    row-gap: 4px;
    column-gap: 4px;
    padding: 1px 0;
  }
  .onboard-duel-dock .px-d6-wrap {
    min-width: 32px;
    gap: 2px;
  }
  .onboard-duel-dock .px-d6-cube {
    width: 28px;
    height: 28px;
    border-width: 1.5px;
    border-radius: 5px;
  }
  .onboard-duel-dock .px-pip-grid {
    width: 17px;
    height: 17px;
  }
  .onboard-duel-dock .px-d6-caption {
    font-size: 8.5px;
    font-weight: 800;
    line-height: 1.15;
    color: #e2e8f0;
    letter-spacing: -0.01em;
  }
}
`;

export const OnBoardShootingDock: React.FC<OnBoardShootingDockProps> = ({
  state,
  seq,
  embedded = false,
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
  onVisualBurst,
}) => {
  const atkRollKey = `atk_${seq.attackDice.length}_${seq.attackerId}_${seq.defenderId}_${seq.weapon.id}`;
  const defRollKey = `def_${seq.defenseDice.length}_${seq.defenderId}_${seq.attackerId}_${seq.weapon.id}`;
  const [atkDoneKey, setAtkDoneKey] = useState<string | null>(null);
  const [defDoneKey, setDefDoneKey] = useState<string | null>(null);
  const [smartDiceMode, setSmartDiceMode] = useState<boolean>(
    () => preferredSmartDiceMode
  );
  const ruleScopeKey = `${seq.attackerId}_${seq.defenderId}_${seq.weapon.id}`;
  const currentStageKey = `${seq.attackerId}_${seq.defenderId}_${seq.weapon.id}_${seq.stage}`;
  const [manualHoldStageKey, setManualHoldStageKey] = useState<string | null>(
    null
  );
  const [rerollingState, setRerollingState] = useState<{
    atkStageKey: string | null;
    defStageKey: string | null;
  }>({ atkStageKey: null, defStageKey: null });
  const [rerollCapture, setRerollCapture] = useState<{
    stageKey: string;
    side: 'atk' | 'def';
    dieId: string;
    oldValue: number;
  } | null>(null);
  const [scopedRules, setScopedRules] = useState<{
    key: string;
    stack: KtGlossaryEntry[];
  }>({ key: ruleScopeKey, stack: [] });

  useEffect(() => {
    sfx.playTargetLock();
    if (seq.attackDice.length > 0 && seq.stage === 'roll_defense') {
      sfx.playDiceClatter(seq.attackDice.length);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq.attackerId, seq.defenderId, seq.weapon.id]);

  const ruleStack = scopedRules.key === ruleScopeKey ? scopedRules.stack : [];
  const isReadingRuleCard = ruleStack.length > 0;
  const atkReady = atkDoneKey === atkRollKey || seq.attackDice.length === 0;
  const defReady = defDoneKey === defRollKey || seq.defenseDice.length === 0;
  const isDieRerolling =
    rerollingState.atkStageKey === currentStageKey ||
    rerollingState.defStageKey === currentStageKey;
  const holdForManualConfirm = manualHoldStageKey === currentStageKey;

  const shootingDecision = evaluateShootingDecisionStep(state, seq, {
    holdForManualConfirm,
  });
  const shootingAction = shootingDecision.action;
  const shootingDelayMs = shootingDecision.delayMs;

  const shootCallbacksRef = useRef({
    onConfirmLockTarget,
    onRollAttackDice,
    onRollDefenseDice,
    onApplyFinalDamage,
    onVisualBurst,
  });
  useEffect(() => {
    shootCallbacksRef.current = {
      onConfirmLockTarget,
      onRollAttackDice,
      onRollDefenseDice,
      onApplyFinalDamage,
      onVisualBurst,
    };
  }, [
    onConfirmLockTarget,
    onRollAttackDice,
    onRollDefenseDice,
    onApplyFinalDamage,
    onVisualBurst,
  ]);

  useEffect(() => {
    if (!smartDiceMode || isReadingRuleCard || isDieRerolling) return;
    if (
      shootingAction === 'idle' ||
      shootingAction === 'pause_for_attacker' ||
      shootingAction === 'pause_for_defender'
    ) {
      return;
    }
    if (shootingAction === 'auto_roll_defense' && !atkReady) return;
    if (shootingAction === 'auto_apply_damage' && !defReady) return;

    const timer = globalThis.setTimeout(() => {
      const cbs = shootCallbacksRef.current;
      if (shootingAction === 'auto_confirm_lock') {
        cbs.onVisualBurst?.('fire', false);
        cbs.onConfirmLockTarget();
      } else if (shootingAction === 'auto_roll_attack') {
        setAtkDoneKey(null);
        sfx.playDiceClatter(seq.expectedAttackDice);
        cbs.onVisualBurst?.('fire', false);
        cbs.onRollAttackDice();
      } else if (shootingAction === 'auto_roll_defense') {
        setDefDoneKey(null);
        sfx.playDiceClatter(Math.max(1, seq.expectedDefenseDice));
        cbs.onRollDefenseDice();
      } else if (shootingAction === 'auto_apply_damage') {
        sfx.playShoot(Boolean(seq.weapon.isPlasma));
        cbs.onVisualBurst?.('impact', seq.finalCritHits > 0);
        cbs.onApplyFinalDamage();
      }
    }, shootingDelayMs);

    return () => globalThis.clearTimeout(timer);
  }, [
    smartDiceMode,
    isReadingRuleCard,
    isDieRerolling,
    shootingAction,
    shootingDelayMs,
    atkReady,
    defReady,
    seq.stage,
    seq.attackerId,
    seq.defenderId,
    seq.weapon.id,
    seq.weapon.isPlasma,
    seq.expectedAttackDice,
    seq.expectedDefenseDice,
    seq.finalCritHits,
  ]);

  const handleToggleSmartDice = () => {
    sfx.playClick();
    const next = !smartDiceMode;
    preferredSmartDiceMode = next;
    setSmartDiceMode(next);
    if (!next && state.fastDiceMode && onToggleFastDice) {
      onToggleFastDice();
    }
  };

  const weaponRuleEntries = buildWeaponRuleEntries(seq.weapon);
  const activeRuleEntry =
    ruleStack.length > 0 ? ruleStack[ruleStack.length - 1] : null;
  const handleToggleRule = (entry: KtGlossaryEntry) => {
    setScopedRules((prev) => {
      const current = prev.key === ruleScopeKey ? prev.stack : [];
      const top = current.length > 0 ? current[current.length - 1] : null;
      if (top && top.id === entry.id) return { key: ruleScopeKey, stack: [] };
      return { key: ruleScopeKey, stack: [entry] };
    });
  };
  const handleSelectNestedRule = (entry: KtGlossaryEntry) => {
    setScopedRules((prev) => {
      const current = prev.key === ruleScopeKey ? prev.stack : [];
      const top = current.length > 0 ? current[current.length - 1] : null;
      if (top && top.id === entry.id) return { key: ruleScopeKey, stack: [] };
      return { key: ruleScopeKey, stack: [...current, entry] };
    });
  };
  const handleRuleBack = () => {
    setScopedRules((prev) => {
      const current = prev.key === ruleScopeKey ? prev.stack : [];
      return {
        key: ruleScopeKey,
        stack: current.length > 1 ? current.slice(0, -1) : [],
      };
    });
  };
  const handleRuleClose = () => {
    setScopedRules({ key: ruleScopeKey, stack: [] });
  };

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
  const humanFirefightPloys = humanAllPloys.filter((p) => p.type === 'firefight');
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
    atkReady &&
    (seq.stage === 'roll_defense' || seq.stage === 'settled') &&
    canHumanControlAtk &&
    !seq.attackerRerolled &&
    (atkTeam.cp >= 1 || atkTeam.freeRerollAvailable);

  const canHumanRerollDef =
    defReady &&
    seq.stage === 'settled' &&
    canHumanControlDef &&
    !seq.defenderRerolled &&
    (defTeam.cp >= 1 || defTeam.freeRerollAvailable);

  const atkHitsCount = seq.attackDice.filter(
    (d) => d.status === 'crit' || d.status === 'normal'
  ).length;
  const atkCritsCount = seq.attackDice.filter((d) => d.status === 'crit').length;

  const netDamageAfterDr = Math.max(
    0,
    seq.totalDamage - seq.drSavedDamage - (seq.riledIgnoredDamage ?? 0)
  );

  const showDefMightBar =
    Boolean(onFlipNobzEngageAndRile) &&
    canHumanControlDef &&
    isNonGrotNob(defender) &&
    (seq.stage === 'roll_defense' || seq.stage === 'confirm_target') &&
    (defender.order === 'conceal' || (defender.riledTokens ?? 0) < 1);

  const showAtkMightBar =
    Boolean(onFlipNobzEngageAndRile) &&
    canHumanControlAtk &&
    isNonGrotNob(attacker) &&
    (seq.stage === 'confirm_target' || seq.stage === 'roll_attack') &&
    (attacker.order === 'conceal' || (attacker.riledTokens ?? 0) < 1);

  const luckyGrotAtkReady =
    Boolean(onTriggerLuckyGrotShooting) &&
    canHumanControlAtk &&
    isNobzGrot(attacker) &&
    seq.stage === 'roll_defense' &&
    atkReady &&
    !seq.luckyGrotUsedAtk &&
    !seq.attackerRerolled &&
    seq.attackDice.some((d) => d.status === 'fail');

  const luckyGrotDefReady =
    Boolean(onTriggerLuckyGrotShooting) &&
    canHumanControlDef &&
    isNobzGrot(defender) &&
    seq.stage === 'settled' &&
    defReady &&
    !seq.luckyGrotUsedDef &&
    !seq.defenderRerolled &&
    seq.defenseDice.some((d) => d.status === 'fail');

  const eligibleRiledNormal = Math.max(
    0,
    Math.min(
      seq.totalDamage - seq.drSavedDamage,
      seq.riledEligibleNormalDamage ?? 0
    )
  );
  const canUseRiledIgnore =
    Boolean(onTriggerRiledIgnoreShooting) &&
    seq.stage === 'settled' &&
    defReady &&
    canHumanControlDef &&
    isNonGrotNob(defender) &&
    defender.order === 'engage' &&
    ((defender.riledTokens ?? 0) > 0 || Boolean(seq.riledAvailableAtStart)) &&
    !seq.riledSpentInAction &&
    !seq.riledGainedInAction &&
    seq.totalDamage - seq.drSavedDamage > 0 &&
    eligibleRiledNormal > 0;

  const isStrictlyMeleeOnlyPloy = (fp: PloyCard): boolean => {
    if (
      fp.id === 'ploy_nobz_duff_up' ||
      fp.id === 'ploy_nobz_ere_we_go' ||
      fp.id === 'ploy_nobz_krump_em' ||
      fp.id === 'ploy_krump_em' ||
      fp.id === 'ploy_pack_ambush' ||
      fp.id === 'ploy_death_howl'
    ) {
      return true;
    }
    const desc = fp.description ?? '';
    return (
      /(?:近战武器|肉搏中|禁止使用【格挡)/.test(desc) &&
      !/(?:所有武器|远程|射击)/.test(desc)
    );
  };

  const castablePloys =
    onQuickActivatePloy &&
    (seq.stage === 'confirm_target' ||
      seq.stage === 'roll_defense' ||
      seq.stage === 'settled')
      ? humanFirefightPloys.filter((fp) => {
          if (humanTeam.activePloys.includes(fp.id)) return false;
          if (isStrictlyMeleeOnlyPloy(fp)) {
            return false;
          }
          if (fp.id === 'ploy_nobz_lucky_grot') {
            return luckyGrotAtkReady || luckyGrotDefReady;
          }
          if (fp.id === 'ploy_nobz_up_for_a_scrap') {
            return (
              seq.stage === 'settled' &&
              defReady &&
              !seq.upForAScrapUsed &&
              canHumanControlDef &&
              isNonGrotNob(defender) &&
              defender.order === 'engage' &&
              defender.hp - netDamageAfterDr > 0 &&
              netDamageAfterDr > 0 &&
              seq.targeting.distanceInches <= 2.05
            );
          }
          return true;
        })
      : [];

  const hasLuckyGrotInPloys = castablePloys.some(
    (p) => p.id === 'ploy_nobz_lucky_grot'
  );
  const showDirectLuckyGrotChip =
    !hasLuckyGrotInPloys && (luckyGrotAtkReady || luckyGrotDefReady);

  const hasAnyTacticalChip =
    showAtkMightBar ||
    showDefMightBar ||
    canUseRiledIgnore ||
    showDirectLuckyGrotChip ||
    castablePloys.length > 0 ||
    (onQuickActivatePloy && humanActiveAllPloys.length > 0) ||
    Boolean(seq.riledSpentInAction && seq.riledIgnoreRoll !== undefined) ||
    Boolean(seq.drRolls && seq.drRolls.length > 0) ||
    seq.ironHaloSaved > 0;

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

  const previewHp =
    seq.stage === 'settled' && defReady
      ? Math.max(0, defender.hp - netDamageAfterDr)
      : defender.hp;
  const hpPct = Math.max(0, Math.min(100, (previewHp / Math.max(1, defender.maxHp)) * 100));

  const notesTooltip = (
    seq.stage === 'confirm_target' ? seq.previewModifiers : seq.summaryLines
  ).join(' | ');

  const centerSubText =
    seq.stage === 'settled' && defReady
      ? netDamageAfterDr > 0
        ? `实伤 -${netDamageAfterDr} HP`
        : '0 伤害'
      : seq.attackDice.length > 0 && atkReady
      ? `${atkHitsCount}中${atkCritsCount > 0 ? `(${atkCritsCount}暴)` : ''}`
      : `伤${seq.weapon.dmgNormal}/${seq.weapon.dmgCrit} · ${seq.targeting.distanceInches}"`;

  const handleRerollAtkDie = (dieId: string) => {
    const prevDie = seq.attackDice.find((d) => d.id === dieId);
    setManualHoldStageKey(currentStageKey);
    if (prevDie) {
      setRerollCapture({
        stageKey: currentStageKey,
        side: 'atk',
        dieId,
        oldValue: prevDie.value,
      });
    }
    sfx.playRerollDie();
    onCommandRerollAttackDie(dieId);
  };

  const handleRerollDefDie = (dieId: string) => {
    const prevDie = seq.defenseDice.find((d) => d.id === dieId);
    setManualHoldStageKey(currentStageKey);
    if (prevDie) {
      setRerollCapture({
        stageKey: currentStageKey,
        side: 'def',
        dieId,
        oldValue: prevDie.value,
      });
    }
    sfx.playRerollDie();
    onCommandRerollDefenseDie(dieId);
  };

  const activeCapture =
    rerollCapture && rerollCapture.stageKey === currentStageKey
      ? rerollCapture
      : null;
  const capturedUpdatedDie = activeCapture
    ? (activeCapture.side === 'atk' ? seq.attackDice : seq.defenseDice).find(
        (d) => d.id === activeCapture.dieId
      )
    : undefined;

  let rerollResultBanner: { text: string; isRolling: boolean } | null = null;
  if (activeCapture && isDieRerolling) {
    rerollResultBanner = {
      text:
        activeCapture.side === 'atk'
          ? `重投翻滚中：原 ${activeCapture.oldValue} 点 · 等待新骰面落地...`
          : `防骰重投翻滚中：原 ${activeCapture.oldValue} 点 · 等待新骰面落地...`,
      isRolling: true,
    };
  } else if (activeCapture && capturedUpdatedDie) {
    const prefix = activeCapture.side === 'atk' ? '重投结果' : '防骰重投';
    rerollResultBanner = {
      text: `${prefix}：${activeCapture.oldValue} → ${describeRolledDieOutcome(
        capturedUpdatedDie
      )} · 请核对后手动确认`,
      isRolling: false,
    };
  } else if (
    seq.stage === 'settled' &&
    seq.riledSpentInAction &&
    seq.riledIgnoreRoll !== undefined
  ) {
    rerollResultBanner = {
      text: `激怒掷骰：${seq.riledIgnoreRoll} · 免除 ${
        seq.riledIgnoredDamage ?? 0
      } 伤 · 请确认`,
      isRolling: false,
    };
  } else if (seq.stage === 'roll_defense' && seq.attackerRerolled) {
    const rerolledAtk = seq.attackDice.find((d) => d.rerolled);
    if (rerolledAtk) {
      rerollResultBanner = {
        text: `重投结果：${describeRolledDieOutcome(
          rerolledAtk
        )} · 请核对后手动确认`,
        isRolling: false,
      };
    }
  } else if (seq.stage === 'settled' && seq.defenderRerolled) {
    const rerolledDef = seq.defenseDice.find((d) => d.rerolled);
    if (rerolledDef) {
      rerollResultBanner = {
        text: `防骰重投：${describeRolledDieOutcome(
          rerolledDef
        )} · 请核对后手动确认`,
        isRolling: false,
      };
    }
  } else if (
    (seq.stage === 'roll_defense' && seq.luckyGrotUsedAtk) ||
    (seq.stage === 'settled' && seq.luckyGrotUsedDef)
  ) {
    rerollResultBanner = {
      text: '走运屁精改骰完成 · 请核对骰面后手动确认',
      isRolling: false,
    };
  }

  const hasManualResultToConfirm =
    (seq.stage === 'roll_defense' &&
      (seq.attackerRerolled ||
        Boolean(seq.luckyGrotUsedAtk) ||
        holdForManualConfirm)) ||
    (seq.stage === 'settled' &&
      (seq.defenderRerolled ||
        Boolean(seq.luckyGrotUsedDef) ||
        Boolean(seq.riledSpentInAction) ||
        holdForManualConfirm));

  const smartStatusBanner = isReadingRuleCard
    ? { text: '查阅词条规则中 · 自动推进已暂停', isDecision: false }
    : smartDiceMode &&
      (shootingDecision.action === 'pause_for_attacker' ||
        shootingDecision.action === 'pause_for_defender')
    ? {
        text: `决策暂停 · ${shootingDecision.pauseReason ?? '可重投或发动计谋'}`,
        isDecision: true,
      }
    : null;

  return (
    <div
      className={`combat-modal onboard-duel-dock${embedded ? ' is-embedded' : ''}`}
      role="dialog"
      aria-label="远程射击交锋控制台"
    >
      <style>{DOCK_SCOPED_CSS}</style>

      {/* 1. VS Fighter Header Strip (34px) */}
      <div className="duel-vs-header">
        <div className="duel-fighter-pill">
          <img
            src={getOperativeDataUrl(attacker.template, true, atkSkinId)}
            alt={attacker.template.shortName}
            className="kt-pixel-img duel-avatar"
          />
          <div className="duel-fighter-meta">
            <span className="duel-fighter-name">{attacker.template.shortName}</span>
            <span className="duel-fighter-sub">
              {stripLeadingEmojiNoise(seq.weapon.name)} ({seq.expectedAttackDice}骰 {seq.expectedHit}+ 伤
              {seq.weapon.dmgNormal}/{seq.weapon.dmgCrit})
            </span>
          </div>
        </div>

        <div className="duel-center-badge" title={notesTooltip || undefined}>
          <span className="duel-center-title">
            <span className="duel-full-label">射击交锋</span>
            <span className="duel-short-label">射击</span>
          </span>
          <span className="duel-center-dmg">{centerSubText}</span>
        </div>

        <div className="duel-fighter-pill right">
          <div className="duel-fighter-meta">
            <span className="duel-fighter-name">{defender.template.shortName}</span>
            <span className="duel-fighter-sub">
              HP {previewHp}/{defender.maxHp} · 甲{seq.expectedSave}+
              {seq.targeting.inCover ? ' · 掩体' : ''}
            </span>
            <div className="duel-hp-track">
              <div
                className="duel-hp-fill"
                style={{
                  width: `${hpPct}%`,
                  background: hpPct > 45 ? '#22c55e' : hpPct > 20 ? '#f59e0b' : '#ef4444',
                }}
              />
            </div>
          </div>
          <img
            src={getOperativeDataUrl(defender.template, true, defSkinId)}
            alt={defender.template.shortName}
            className="kt-pixel-img duel-avatar"
          />
        </div>

        <div className="duel-header-tools">
          <button
            type="button"
            className={`duel-mini-icon-btn ${smartDiceMode ? 'on' : ''}`}
            onClick={handleToggleSmartDice}
            title="智能快决：自动锁敌投骰，仅在可重投/发动计谋决策点暂停（点击切换手动分步）"
          >
            <span className="duel-full-label">
              {smartDiceMode ? '智能快决' : '手动分步'}
            </span>
            <span className="duel-short-label">
              {smartDiceMode ? '智能' : '手动'}
            </span>
          </button>
          {seq.stage === 'confirm_target' && (
            <button
              type="button"
              className="duel-mini-icon-btn"
              onClick={onCancelTargetPreview}
              aria-label="取消目标锁定"
              title="取消目标预览"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {smartStatusBanner && (
        <div
          className={`duel-smart-status-bar${
            smartStatusBanner.isDecision ? ' is-decision' : ''
          }`}
        >
          <span>{smartStatusBanner.text}</span>
        </div>
      )}

      {rerollResultBanner && (
        <div
          className={`duel-reroll-result-banner${
            rerollResultBanner.isRolling ? ' is-rolling' : ''
          }`}
          role="status"
          aria-live="polite"
        >
          <span>{rerollResultBanner.text}</span>
        </div>
      )}

      {/* 1b. Zero-Icon Clickable Weapon Rules Row + Inline Rule Focus Card */}
      {weaponRuleEntries.length > 0 && (
        <div className="duel-weapon-rules-row" aria-label="武器规则词条">
          <span className="duel-weapon-rules-group">
            {weaponRuleEntries.map((entry, idx) => (
              <React.Fragment key={`${seq.weapon.id}-rule-${entry.id}-${idx}`}>
                {idx > 0 && <span className="ktcn-rule-sep">，</span>}
                <button
                  type="button"
                  className={`kt-term-link${
                    activeRuleEntry?.id === entry.id ? ' is-active' : ''
                  }`}
                  data-glossary-id={entry.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleRule(entry);
                  }}
                >
                  {entry.titleZh}
                </button>
              </React.Fragment>
            ))}
          </span>
        </div>
      )}

      {activeRuleEntry && (
        <KtRuleFocusCard
          entry={activeRuleEntry}
          canGoBack={ruleStack.length > 1}
          onBack={handleRuleBack}
          onClose={handleRuleClose}
          onSelectTerm={handleSelectNestedRule}
          className="duel-rule-focus-card"
        />
      )}

      {/* 2. Side-by-Side Live Dice Clash Arena (72px) */}
      <div className="duel-dice-arena dice-tray-row">
        <div
          className={`duel-tray-col ${seq.stage === 'roll_attack' ? 'active-turn' : ''}`}
        >
          <div className="duel-tray-head">
            <span>
              攻方骰池 ({seq.expectedAttackDice}骰 {seq.expectedHit}+)
            </span>
            {canHumanRerollAtk && seq.attackDice.some((d) => d.status === 'fail') && (
              <span className="duel-reroll-pill">
                {atkTeam.freeRerollAvailable ? '免费重投' : '1CP 重投'}
              </span>
            )}
          </div>
          <div className="duel-dice-scroll">
            <AnimatedDiceRow
              dice={seq.attackDice}
              expectedCount={seq.expectedAttackDice}
              rollTriggerKey={atkRollKey}
              canRerollFail={canHumanRerollAtk && !isDieRerolling}
              diceSkinId={atkVfxId}
              onRerollDie={handleRerollAtkDie}
              onRerollAnimationStateChange={(isRolling) => {
                setRerollingState((prev) => {
                  const nextKey = isRolling ? currentStageKey : null;
                  if (prev.atkStageKey === nextKey) return prev;
                  return { ...prev, atkStageKey: nextKey };
                });
              }}
              onAnimationComplete={() => {
                setAtkDoneKey(atkRollKey);
                if (seq.attackDice.some((d) => d.status === 'crit')) {
                  sfx.playCritChime();
                }
              }}
            />
          </div>
        </div>

        <div
          className={`duel-tray-col ${
            seq.stage === 'roll_defense' && atkReady ? 'active-turn' : ''
          }`}
        >
          <div className="duel-tray-head">
            <span>
              防方骰池 ({seq.expectedDefenseDice}骰 {seq.expectedSave}+)
            </span>
            {canHumanRerollDef && seq.defenseDice.some((d) => d.status === 'fail') && (
              <span className="duel-reroll-pill">
                {defTeam.freeRerollAvailable ? '免费重投' : '1CP 重投'}
              </span>
            )}
          </div>
          <div className="duel-dice-scroll">
            <AnimatedDiceRow
              dice={seq.defenseDice}
              expectedCount={seq.expectedDefenseDice}
              autoCoverCount={seq.expectedAutoCover}
              piercedCount={seq.piercingApplied}
              rollTriggerKey={defRollKey}
              canRerollFail={canHumanRerollDef && !isDieRerolling}
              diceSkinId={defVfxId}
              onRerollDie={handleRerollDefDie}
              onRerollAnimationStateChange={(isRolling) => {
                setRerollingState((prev) => {
                  const nextKey = isRolling ? currentStageKey : null;
                  if (prev.defStageKey === nextKey) return prev;
                  return { ...prev, defStageKey: nextKey };
                });
              }}
              onAnimationComplete={() => setDefDoneKey(defRollKey)}
            />
          </div>
        </div>
      </div>

      {/* 3. Contextual Tactical Chips Strip (28px, rendered ONLY when >= 1 trigger exists) */}
      {hasAnyTacticalChip && (
        <div className="duel-tactical-strip">
          {showAtkMightBar && (
            <button
              type="button"
              className="duel-chip-btn"
              onClick={() =>
                onFlipNobzEngageAndRile!(
                  'attacker',
                  attacker.order === 'conceal',
                  (attacker.riledTokens ?? 0) < 1
                )
              }
            >
              {attacker.order === 'conceal' ? '▲ 交战' : ''}
              {(attacker.riledTokens ?? 0) < 1 ? ' 获激怒' : ''}
            </button>
          )}
          {showDefMightBar && (
            <button
              type="button"
              className="duel-chip-btn"
              onClick={() =>
                onFlipNobzEngageAndRile!(
                  'defender',
                  defender.order === 'conceal',
                  (defender.riledTokens ?? 0) < 1
                )
              }
            >
              {defender.order === 'conceal' ? '▲ 交战' : ''}
              {(defender.riledTokens ?? 0) < 1 ? ' 获激怒' : ''}
            </button>
          )}
          {canUseRiledIgnore && (
            <button
              id="trigger-riled-ignore-shoot-btn"
              type="button"
              className="duel-chip-btn armed"
              onClick={() => {
                setManualHoldStageKey(currentStageKey);
                setRerollCapture(null);
                sfx.playDiceClatter(1);
                onTriggerRiledIgnoreShooting!();
              }}
            >
              激怒免伤 1D6 (最多抵{eligibleRiledNormal}伤)
            </button>
          )}
          {showDirectLuckyGrotChip && (
            <button
              type="button"
              className="duel-chip-btn"
              disabled={humanTeam.cp < 1}
              onClick={() => {
                setManualHoldStageKey(currentStageKey);
                setRerollCapture(null);
                sfx.playStormOrBuff();
                onTriggerLuckyGrotShooting!(
                  luckyGrotDefReady ? 'defender' : 'attacker'
                );
              }}
            >
              走运屁精 (1CP)
            </button>
          )}
          {castablePloys.map((fp) => {
            const isLuckyGrot = fp.id === 'ploy_nobz_lucky_grot';
            const shortTag =
              fp.id === 'ploy_univ_suppress' || fp.id === 'ploy_univ_suppress_fire'
                ? '重投未中'
                : fp.id === 'ploy_univ_go_to_ground'
                ? '隐蔽+遮蔽'
                : fp.id === 'ploy_nobz_up_for_a_scrap'
                ? '2"反击'
                : fp.id === 'ploy_nobz_lucky_grot'
                ? '改最高骰'
                : '';
            return (
              <button
                key={fp.id}
                type="button"
                className="duel-chip-btn"
                disabled={humanTeam.cp < fp.cpCost}
                title={fp.description}
                onClick={() => {
                  setManualHoldStageKey(currentStageKey);
                  if (isLuckyGrot) {
                    setRerollCapture(null);
                  }
                  sfx.playStormOrBuff();
                  if (isLuckyGrot && onTriggerLuckyGrotShooting) {
                    onTriggerLuckyGrotShooting(
                      luckyGrotDefReady ? 'defender' : 'attacker'
                    );
                  } else {
                    onQuickActivatePloy!(fp);
                  }
                }}
              >
                +{fp.name}
                {shortTag ? `(${shortTag})` : ''}·{fp.cpCost}CP
              </button>
            );
          })}
          {onQuickActivatePloy &&
            humanActiveAllPloys.map((ap) => (
              <span key={ap.id} className="duel-chip-tag" title={ap.description}>
                已生效 · {ap.name}
              </span>
            ))}
          {seq.riledSpentInAction && seq.riledIgnoreRoll !== undefined && (
            <span className="duel-chip-tag">
              激怒[{seq.riledIgnoreRoll}] 免伤 {seq.riledIgnoredDamage ?? 0}
            </span>
          )}
          {seq.drRolls && seq.drRolls.length > 0 && (
            <span className="duel-chip-tag">
              顽强抵消 {seq.drSavedDamage} 伤
            </span>
          )}
          {seq.ironHaloSaved > 0 && (
            <span className="duel-chip-tag">力场减免 {seq.ironHaloSaved} 伤</span>
          )}
        </div>
      )}

      {/* 4. Primary Tactile Progression Button Row (44px) */}
      <div className="duel-action-footer">
        {seq.stage === 'confirm_target' && (
          <>
            <button
              id="cancel-shoot-preview-btn"
              type="button"
              className="duel-cta-secondary"
              onClick={onCancelTargetPreview}
            >
              ↩ 取消
            </button>
            <button
              id="confirm-lock-shoot-btn"
              type="button"
              className="duel-cta-primary"
              onClick={() => {
                sfx.playClick();
                onVisualBurst?.('fire', false);
                onConfirmLockTarget();
              }}
            >
              锁定开火 (-{seq.apCost}AP)
            </button>
          </>
        )}

        {seq.stage === 'roll_attack' && (
          <button
            id="roll-attack-dice-btn"
            type="button"
            className="duel-cta-primary"
            onClick={() => {
              setAtkDoneKey(null);
              sfx.playDiceClatter(seq.expectedAttackDice);
              onVisualBurst?.('fire', false);
              onRollAttackDice();
            }}
          >
            投掷攻击骰 ({seq.expectedAttackDice} 颗)
          </button>
        )}

        {seq.stage === 'roll_defense' && (
          <button
            id="roll-defense-dice-btn"
            type="button"
            className="duel-cta-primary"
            disabled={!atkReady || isDieRerolling}
            onClick={() => {
              setDefDoneKey(null);
              sfx.playDiceClatter(Math.max(1, seq.expectedDefenseDice));
              onRollDefenseDice();
            }}
          >
            {isDieRerolling
              ? '重投翻滚中...'
              : !atkReady
              ? '攻击骰翻滚结算中...'
              : hasManualResultToConfirm
              ? `确认重投结果 · 投防方骰 (${seq.expectedDefenseDice} 颗)`
              : `投掷防方骰 (${seq.expectedDefenseDice} 颗)`}
          </button>
        )}

        {seq.stage === 'settled' && (
          <button
            id="confirm-shooting-btn"
            type="button"
            className="duel-cta-primary"
            disabled={!defReady || isDieRerolling}
            onClick={() => {
              sfx.playShoot(Boolean(seq.weapon.isPlasma));
              onVisualBurst?.('impact', seq.finalCritHits > 0);
              onApplyFinalDamage();
            }}
          >
            {isDieRerolling
              ? '重投翻滚中...'
              : !defReady
              ? '防方骰翻滚结算中...'
              : hasManualResultToConfirm
              ? netDamageAfterDr > 0
                ? `确认结果 · 结算伤害 (-${netDamageAfterDr} HP)`
                : '确认结果 · 结算交火 (0 伤)'
              : netDamageAfterDr > 0
              ? `结算伤害 (-${netDamageAfterDr} HP)`
              : '结算交火 (0 伤)'}
          </button>
        )}
      </div>
    </div>
  );
};

export const OnBoardMeleeDock: React.FC<OnBoardMeleeDockProps> = ({
  state,
  duel,
  embedded = false,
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
  onVisualBurst,
}) => {
  const matkRollKey = `matk_${duel.attackerRawRolls.length}_${duel.attackerId}_${duel.defenderId}_${duel.attackerWeapon.id}`;
  const mdefRollKey = `mdef_${duel.defenderRawRolls.length}_${duel.defenderId}_${duel.attackerId}_${duel.defenderWeapon.id}`;
  const [atkDoneKey, setAtkDoneKey] = useState<string | null>(null);
  const [defDoneKey, setDefDoneKey] = useState<string | null>(null);
  const [smartDiceMode, setSmartDiceMode] = useState<boolean>(
    () => preferredSmartDiceMode
  );
  const ruleScopeKey = `${duel.attackerId}_${duel.defenderId}_${duel.attackerWeapon.id}_${duel.defenderWeapon.id}`;
  const currentMeleeStageKey = `${duel.attackerId}_${duel.defenderId}_${duel.attackerWeapon.id}_${duel.stage}`;
  const [manualHoldStageKey, setManualHoldStageKey] = useState<string | null>(
    null
  );
  const [scopedRules, setScopedRules] = useState<{
    key: string;
    stack: KtGlossaryEntry[];
  }>({ key: ruleScopeKey, stack: [] });

  useEffect(() => {
    sfx.playTargetLock();
    if (duel.attackerRawRolls.length > 0 && duel.stage === 'roll_defender') {
      sfx.playDiceClatter(duel.attackerRawRolls.length);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel.attackerId, duel.defenderId, duel.attackerWeapon.id]);

  const ruleStack = scopedRules.key === ruleScopeKey ? scopedRules.stack : [];
  const isReadingRuleCard = ruleStack.length > 0;
  const atkWeaponRuleEntries = buildWeaponRuleEntries(duel.attackerWeapon);
  const defWeaponRuleEntries = buildWeaponRuleEntries(duel.defenderWeapon);
  const activeRuleEntry =
    ruleStack.length > 0 ? ruleStack[ruleStack.length - 1] : null;
  const handleToggleRule = (entry: KtGlossaryEntry) => {
    setScopedRules((prev) => {
      const current = prev.key === ruleScopeKey ? prev.stack : [];
      const top = current.length > 0 ? current[current.length - 1] : null;
      if (top && top.id === entry.id) return { key: ruleScopeKey, stack: [] };
      return { key: ruleScopeKey, stack: [entry] };
    });
  };
  const handleSelectNestedRule = (entry: KtGlossaryEntry) => {
    setScopedRules((prev) => {
      const current = prev.key === ruleScopeKey ? prev.stack : [];
      const top = current.length > 0 ? current[current.length - 1] : null;
      if (top && top.id === entry.id) return { key: ruleScopeKey, stack: [] };
      return { key: ruleScopeKey, stack: [...current, entry] };
    });
  };
  const handleRuleBack = () => {
    setScopedRules((prev) => {
      const current = prev.key === ruleScopeKey ? prev.stack : [];
      return {
        key: ruleScopeKey,
        stack: current.length > 1 ? current.slice(0, -1) : [],
      };
    });
  };
  const handleRuleClose = () => {
    setScopedRules({ key: ruleScopeKey, stack: [] });
  };

  const attacker = state.operatives.find((o) => o.uid === duel.attackerId);
  const defender = state.operatives.find((o) => o.uid === duel.defenderId);

  const atkReady = atkDoneKey === matkRollKey || duel.attackerRawRolls.length === 0;
  const defReady = defDoneKey === mdefRollKey || duel.defenderRawRolls.length === 0;
  const holdForManualConfirm = manualHoldStageKey === currentMeleeStageKey;

  const meleeDecision = evaluateMeleeDecisionStep(state, duel, {
    holdForManualConfirm,
  });
  const meleeAction = meleeDecision.action;
  const meleeDelayMs = meleeDecision.delayMs;

  const meleeCallbacksRef = useRef({
    onConfirmLockMelee,
    onRollMeleeAttacker,
    onRollMeleeDefender,
    onCloseFinishedMelee,
  });
  useEffect(() => {
    meleeCallbacksRef.current = {
      onConfirmLockMelee,
      onRollMeleeAttacker,
      onRollMeleeDefender,
      onCloseFinishedMelee,
    };
  }, [
    onConfirmLockMelee,
    onRollMeleeAttacker,
    onRollMeleeDefender,
    onCloseFinishedMelee,
  ]);

  useEffect(() => {
    if (!smartDiceMode || isReadingRuleCard) return;
    if (meleeAction === 'idle' || meleeAction === 'pause_for_resolution') return;
    if (meleeAction === 'auto_roll_defender' && !atkReady) return;
    if (meleeAction === 'auto_close_finished' && !defReady) return;

    const timer = globalThis.setTimeout(() => {
      const cbs = meleeCallbacksRef.current;
      if (meleeAction === 'auto_confirm_lock') {
        cbs.onConfirmLockMelee();
      } else if (meleeAction === 'auto_roll_attacker') {
        setAtkDoneKey(null);
        sfx.playDiceClatter(duel.atkExpectedDice);
        cbs.onRollMeleeAttacker();
      } else if (meleeAction === 'auto_roll_defender') {
        setDefDoneKey(null);
        sfx.playDiceClatter(duel.defExpectedDice);
        cbs.onRollMeleeDefender();
      } else if (meleeAction === 'auto_close_finished') {
        cbs.onCloseFinishedMelee();
      }
    }, meleeDelayMs);

    return () => globalThis.clearTimeout(timer);
  }, [
    smartDiceMode,
    isReadingRuleCard,
    meleeAction,
    meleeDelayMs,
    atkReady,
    defReady,
    duel.stage,
    duel.finished,
    duel.attackerId,
    duel.defenderId,
    duel.attackerWeapon.id,
    duel.atkExpectedDice,
    duel.defExpectedDice,
  ]);

  const handleToggleSmartDice = () => {
    sfx.playClick();
    const next = !smartDiceMode;
    preferredSmartDiceMode = next;
    setSmartDiceMode(next);
    if (!next && state.fastDiceMode && onToggleFastDice) {
      onToggleFastDice();
    }
  };

  const activeOp = duel.activeTurn === 'attacker' ? attacker : defender;
  const isAiStep =
    duel.stage === 'duel' &&
    defReady &&
    !duel.finished &&
    state.mode === 'pve' &&
    activeOp?.side === 'enemy';

  // AI step auto-resolution guarded with globalThis.setTimeout / clearTimeout (WX-11)
  useEffect(() => {
    if (!isAiStep || isReadingRuleCard || !duel.coachRecommendation) return;
    const timer = globalThis.setTimeout(() => {
      const pool =
        duel.activeTurn === 'attacker' ? duel.attackerPool : duel.defenderPool;
      const oppPool =
        duel.activeTurn === 'attacker' ? duel.defenderPool : duel.attackerPool;
      const rec = duel.coachRecommendation!;
      const die = pool.find((d) => d.id === rec.dieId) || pool[0];
      if (!die) return;
      const oppWeapon =
        duel.activeTurn === 'attacker'
          ? duel.defenderWeapon
          : duel.attackerWeapon;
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
      if (act === 'parry') {
        sfx.playParry();
      } else {
        sfx.playSlash();
      }
      onVisualBurst?.(act, die.status === 'crit');
      onPlayerChooseMeleeDie(die.id, act);
    }, 520);
    return () => globalThis.clearTimeout(timer);
  }, [isAiStep, isReadingRuleCard, duel, onPlayerChooseMeleeDie, onVisualBurst]);

  if (!attacker || !defender) return null;

  const humanSide =
    state.mode === 'pvp'
      ? state.activeTurnSide
      : state.mode === 'online_pvp'
      ? state.onlineRole
      : 'player';
  const humanTeam = humanSide === 'enemy' ? state.enemy : state.player;
  const humanAllPloys = getCombinedPloysForRoster(humanTeam.roster.ploys);
  const humanFirefightPloys = humanAllPloys.filter((p) => p.type === 'firefight');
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

  const luckyGrotAtkReady =
    Boolean(onTriggerLuckyGrotMelee) &&
    canHumanControlAtk &&
    isNobzGrot(attacker) &&
    duel.stage === 'roll_defender' &&
    atkReady &&
    !duel.luckyGrotUsedAtk &&
    duel.attackerRawRolls.some((d) => d.status === 'fail');

  const luckyGrotDefReady =
    Boolean(onTriggerLuckyGrotMelee) &&
    canHumanControlDef &&
    isNobzGrot(defender) &&
    duel.stage === 'duel' &&
    defReady &&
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

  // INV-06: Strictly exclude ranged-only 'ploy_univ_suppress_fire' and non-melee ploys
  const castablePloys =
    onQuickActivatePloy &&
    (duel.stage === 'confirm_target' ||
      duel.stage === 'roll_defender' ||
      (duel.stage === 'duel' && !duel.finished))
      ? humanFirefightPloys.filter((fp) => {
          if (humanTeam.activePloys.includes(fp.id)) return false;
          if (
            fp.id === 'ploy_nobz_up_for_a_scrap' ||
            fp.id === 'ploy_nobz_ere_we_go' ||
            fp.id === 'ploy_univ_suppress' ||
            fp.id === 'ploy_univ_suppress_fire'
          ) {
            return false;
          }
          if (fp.id === 'ploy_nobz_lucky_grot') {
            return luckyGrotAtkReady || luckyGrotDefReady;
          }
          return true;
        })
      : [];

  const hasLuckyGrotInPloys = castablePloys.some(
    (p) => p.id === 'ploy_nobz_lucky_grot'
  );
  const showDirectLuckyGrotChip =
    !hasLuckyGrotInPloys && (luckyGrotAtkReady || luckyGrotDefReady);

  const hasAnyTacticalChip =
    Boolean(duel.duffUpActive) ||
    showAtkCollectRiled ||
    showDefCollectRiled ||
    showDirectLuckyGrotChip ||
    (duel.stage === 'duel' &&
      !duel.finished &&
      Boolean(onToggleMeleeRiledEffect) &&
      (atkCanSpendRiled || defCanSpendRiled)) ||
    castablePloys.length > 0 ||
    (Boolean(onQuickActivatePloy) && humanActiveAllPloys.length > 0);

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

  const atkHpPct = Math.max(
    0,
    Math.min(100, (duel.attackerHp / Math.max(1, attacker.maxHp)) * 100)
  );
  const defHpPct = Math.max(
    0,
    Math.min(100, (duel.defenderHp / Math.max(1, defender.maxHp)) * 100)
  );

  const handleResolveDie = (die: RolledDie, action: 'strike' | 'parry') => {
    if (action === 'parry') {
      sfx.playParry();
    } else {
      sfx.playSlash();
    }
    onVisualBurst?.(action, die.status === 'crit');
    onPlayerChooseMeleeDie(die.id, action);
  };

  const renderMeleeInteractivePool = (
    pool: RolledDie[],
    isAtkSide: boolean
  ) => {
    const oppPool = isAtkSide ? duel.defenderPool : duel.attackerPool;
    const oppWeapon = isAtkSide ? duel.defenderWeapon : duel.attackerWeapon;
    const isThisSideTurn =
      !duel.finished &&
      duel.activeTurn === (isAtkSide ? 'attacker' : 'defender') &&
      !isAiStep &&
      (isAtkSide ? canHumanControlAtk : canHumanControlDef);

    if (pool.length === 0) {
      return (
        <span style={{ fontSize: '10px', color: '#64748b' }}>无剩余命中骰</span>
      );
    }

    return (
      <div className="duel-melee-pool-row">
        {pool.map((d) => {
          const parryOk = canParryWith(d, isAtkSide);
          const isBrutalBlocked =
            !duel.duffUpActive &&
            oppPool.length > 0 &&
            d.status !== 'crit' &&
            oppWeapon.rules.includes('brutal');
          const parryBlockTitle = duel.duffUpActive
            ? '照脸猛揍生效：双方禁止格挡'
            : oppPool.length === 0
            ? '对手已无命中骰可格挡'
            : isBrutalBlocked
            ? '残暴 Brutal: 仅暴击可格挡'
            : '对手仅剩暴击骰，需使用暴击格挡';
          const parryShortLabel = isBrutalBlocked
            ? '残暴禁普挡'
            : duel.duffUpActive
            ? '禁格挡'
            : '格挡';
          const isRec =
            isThisSideTurn && duel.coachRecommendation?.dieId === d.id;

          return (
            <div
              key={d.id}
              className={`duel-melee-die-chip ${
                d.status === 'crit' ? 'crit' : ''
              } ${isRec ? 'rec' : ''}`}
            >
              <span className="duel-die-val">
                {d.status === 'crit' ? `暴${d.value}` : `✓${d.value}`}
              </span>
              {isThisSideTurn && (
                <>
                  <button
                    type="button"
                    className="duel-die-act-btn strike"
                    onClick={() => handleResolveDie(d, 'strike')}
                    title="消耗此骰直接斩击造成伤害"
                  >
                    斩击
                  </button>
                  <button
                    type="button"
                    className="duel-die-act-btn parry"
                    disabled={!parryOk}
                    title={
                      parryOk
                        ? '消耗此骰挑飞对手 1 颗命中骰'
                        : parryBlockTitle
                    }
                    onClick={() => handleResolveDie(d, 'parry')}
                  >
                    {parryOk ? '格挡' : parryShortLabel}
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const lastLogLine = duel.log.length > 0 ? duel.log[duel.log.length - 1] : '';
  const centerSubText = duel.finished
    ? '拼刀结束'
    : duel.stage === 'duel' && defReady
    ? isAiStep
      ? 'AI 出招中...'
      : duel.activeTurn === 'attacker'
      ? `${attacker.template.shortName} 出招`
      : `${defender.template.shortName} 出招`
    : `伤${duel.attackerWeapon.dmgNormal}/${duel.attackerWeapon.dmgCrit} vs ${duel.defenderWeapon.dmgNormal}/${duel.defenderWeapon.dmgCrit}`;

  const smartStatusBanner = isReadingRuleCard
    ? { text: '查阅词条规则中 · 自动推进已暂停', isDecision: false }
    : smartDiceMode &&
      meleeDecision.action === 'pause_for_resolution' &&
      meleeDecision.pauseReason
    ? { text: `决策暂停 · ${meleeDecision.pauseReason}`, isDecision: true }
    : null;

  return (
    <div
      className={`combat-modal onboard-duel-dock${embedded ? ' is-embedded' : ''}`}
      role="dialog"
      aria-label="近战拼刀交锋控制台"
    >
      <style>{DOCK_SCOPED_CSS}</style>

      {/* 1. VS Fighter Header Strip (34px) */}
      <div className="duel-vs-header">
        <div className="duel-fighter-pill">
          <img
            src={getOperativeDataUrl(attacker.template, true, atkSkinId)}
            alt={attacker.template.shortName}
            className="kt-pixel-img duel-avatar"
          />
          <div className="duel-fighter-meta">
            <span className="duel-fighter-name">
              {attacker.template.shortName}
            </span>
            <span className="duel-fighter-sub">
              HP {duel.attackerHp}/{attacker.maxHp} · {stripLeadingEmojiNoise(duel.attackerWeapon.name)} ({duel.atkExpectedDice}骰 {duel.atkExpectedHit}+)
            </span>
            <div className="duel-hp-track left">
              <div
                className="duel-hp-fill"
                style={{
                  width: `${atkHpPct}%`,
                  background: atkHpPct > 45 ? '#38bdf8' : atkHpPct > 20 ? '#f59e0b' : '#ef4444',
                }}
              />
            </div>
          </div>
        </div>

        <div
          className="duel-center-badge"
          title={lastLogLine || duel.previewModifiers.join(' | ') || undefined}
        >
          <span className="duel-center-title">
            <span className="duel-full-label">近战交锋</span>
            <span className="duel-short-label">近战</span>
          </span>
          <span className="duel-center-dmg">{centerSubText}</span>
        </div>

        <div className="duel-fighter-pill right">
          <div className="duel-fighter-meta">
            <span className="duel-fighter-name">
              {defender.template.shortName}
            </span>
            <span className="duel-fighter-sub">
              HP {duel.defenderHp}/{defender.maxHp} · {stripLeadingEmojiNoise(duel.defenderWeapon.name)} ({duel.defExpectedDice}骰 {duel.defExpectedHit}+)
            </span>
            <div className="duel-hp-track">
              <div
                className="duel-hp-fill"
                style={{
                  width: `${defHpPct}%`,
                  background: defHpPct > 45 ? '#22c55e' : defHpPct > 20 ? '#f59e0b' : '#ef4444',
                }}
              />
            </div>
          </div>
          <img
            src={getOperativeDataUrl(defender.template, true, defSkinId)}
            alt={defender.template.shortName}
            className="kt-pixel-img duel-avatar"
          />
        </div>

        <div className="duel-header-tools">
          <button
            type="button"
            className={`duel-mini-icon-btn ${smartDiceMode ? 'on' : ''}`}
            onClick={handleToggleSmartDice}
            title="智能快决：自动接战并双投近战骰，直达斩击/格挡决策点（点击切换手动分步）"
          >
            <span className="duel-full-label">
              {smartDiceMode ? '智能快决' : '手动分步'}
            </span>
            <span className="duel-short-label">
              {smartDiceMode ? '智能' : '手动'}
            </span>
          </button>
          {duel.stage === 'confirm_target' && (
            <button
              type="button"
              className="duel-mini-icon-btn"
              onClick={onCancelMeleePreview}
              aria-label="取消近战锁定"
              title="取消近战"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {smartStatusBanner && (
        <div
          className={`duel-smart-status-bar${
            smartStatusBanner.isDecision ? ' is-decision' : ''
          }`}
        >
          <span>{smartStatusBanner.text}</span>
        </div>
      )}

      {duel.stage === 'roll_defender' && duel.luckyGrotUsedAtk && (
        <div
          className="duel-reroll-result-banner"
          role="status"
          aria-live="polite"
        >
          <span>走运屁精改骰完成 · 请核对攻方骰面后手动确认</span>
        </div>
      )}

      {/* 1b. Zero-Icon Clickable Melee Weapon Rules Row + Inline Rule Focus Card */}
      {(atkWeaponRuleEntries.length > 0 || defWeaponRuleEntries.length > 0) && (
        <div className="duel-weapon-rules-row" aria-label="近战武器规则词条">
          {atkWeaponRuleEntries.length > 0 && (
            <span className="duel-weapon-rules-group">
              <span className="duel-weapon-rules-label">攻</span>
              {atkWeaponRuleEntries.map((entry, idx) => (
                <React.Fragment key={`atk-${duel.attackerWeapon.id}-${entry.id}-${idx}`}>
                  {idx > 0 && <span className="ktcn-rule-sep">，</span>}
                  <button
                    type="button"
                    className={`kt-term-link${
                      activeRuleEntry?.id === entry.id ? ' is-active' : ''
                    }`}
                    data-glossary-id={entry.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleRule(entry);
                    }}
                  >
                    {entry.titleZh}
                  </button>
                </React.Fragment>
              ))}
            </span>
          )}
          {defWeaponRuleEntries.length > 0 && (
            <span className="duel-weapon-rules-group">
              <span className="duel-weapon-rules-label">守</span>
              {defWeaponRuleEntries.map((entry, idx) => (
                <React.Fragment key={`def-${duel.defenderWeapon.id}-${entry.id}-${idx}`}>
                  {idx > 0 && <span className="ktcn-rule-sep">，</span>}
                  <button
                    type="button"
                    className={`kt-term-link${
                      activeRuleEntry?.id === entry.id ? ' is-active' : ''
                    }`}
                    data-glossary-id={entry.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleRule(entry);
                    }}
                  >
                    {entry.titleZh}
                  </button>
                </React.Fragment>
              ))}
            </span>
          )}
        </div>
      )}

      {activeRuleEntry && (
        <KtRuleFocusCard
          entry={activeRuleEntry}
          canGoBack={ruleStack.length > 1}
          onBack={handleRuleBack}
          onClose={handleRuleClose}
          onSelectTerm={handleSelectNestedRule}
          className="duel-rule-focus-card"
        />
      )}

      {/* 2. Side-by-Side Live Dice Clash Arena (72px) */}
      <div className="duel-dice-arena dice-tray-row">
        <div
          className={`duel-tray-col ${
            duel.stage === 'roll_attacker' ||
            (duel.stage === 'duel' &&
              defReady &&
              !duel.finished &&
              duel.activeTurn === 'attacker')
              ? 'active-turn'
              : ''
          }`}
        >
          <div className="duel-tray-head">
            <span>
              攻方骰池 ({duel.atkExpectedDice}骰 {duel.atkExpectedHit}+)
            </span>
            {duel.stage === 'duel' && defReady && !duel.finished && duel.activeTurn === 'attacker' && (
              <span className="duel-reroll-pill">
                {isAiStep ? 'AI出招' : '轮到出招'}
              </span>
            )}
          </div>
          <div className="duel-dice-scroll">
            {duel.stage === 'duel' && defReady ? (
              renderMeleeInteractivePool(duel.attackerPool, true)
            ) : (
              <AnimatedDiceRow
                dice={duel.attackerRawRolls}
                expectedCount={duel.atkExpectedDice}
                rollTriggerKey={matkRollKey}
                diceSkinId={atkVfxId}
                onAnimationComplete={() => setAtkDoneKey(matkRollKey)}
              />
            )}
          </div>
        </div>

        <div
          className={`duel-tray-col ${
            (duel.stage === 'roll_defender' && atkReady) ||
            (duel.stage === 'duel' &&
              defReady &&
              !duel.finished &&
              duel.activeTurn === 'defender')
              ? 'active-turn'
              : ''
          }`}
        >
          <div className="duel-tray-head">
            <span>
              防方骰池 ({duel.defExpectedDice}骰 {duel.defExpectedHit}+)
            </span>
            {duel.stage === 'duel' && defReady && !duel.finished && duel.activeTurn === 'defender' && (
              <span className="duel-reroll-pill">
                {isAiStep ? 'AI出招' : '轮到出招'}
              </span>
            )}
          </div>
          <div className="duel-dice-scroll">
            {duel.stage === 'duel' && defReady ? (
              renderMeleeInteractivePool(duel.defenderPool, false)
            ) : (
              <AnimatedDiceRow
                dice={duel.defenderRawRolls}
                expectedCount={duel.defExpectedDice}
                rollTriggerKey={mdefRollKey}
                diceSkinId={defVfxId}
                onAnimationComplete={() => setDefDoneKey(mdefRollKey)}
              />
            )}
          </div>
        </div>
      </div>

      {/* 3. Contextual Tactical Chips Strip (28px, rendered ONLY when >= 1 trigger exists) */}
      {hasAnyTacticalChip && (
        <div className="duel-tactical-strip">
          {duel.duffUpActive && (
            <span
              className="duel-chip-tag"
              style={{ borderColor: '#ef4444', color: '#fecaca', background: '#4a1212' }}
            >
              照脸猛揍 · 双方禁格挡
            </span>
          )}
          {showAtkCollectRiled && (
            <button
              type="button"
              className="duel-chip-btn"
              onClick={() => {
                setManualHoldStageKey(currentMeleeStageKey);
                onFlipNobzEngageAndRileMelee!(
                  'attacker',
                  attacker.order === 'conceal',
                  (attacker.riledTokens ?? 0) < 1
                );
              }}
            >
              {attacker.order === 'conceal' ? '▲ 交战' : ''}
              {(attacker.riledTokens ?? 0) < 1 ? ' 获激怒' : ''}
            </button>
          )}
          {showDefCollectRiled && (
            <button
              type="button"
              className="duel-chip-btn"
              onClick={() => {
                setManualHoldStageKey(currentMeleeStageKey);
                onFlipNobzEngageAndRileMelee!(
                  'defender',
                  defender.order === 'conceal',
                  (defender.riledTokens ?? 0) < 1
                );
              }}
            >
              {defender.order === 'conceal' ? '▲ 交战' : ''}
              {(defender.riledTokens ?? 0) < 1 ? ' 获激怒' : ''}
            </button>
          )}
          {duel.stage === 'duel' &&
            !duel.finished &&
            onToggleMeleeRiledEffect &&
            atkCanSpendRiled && (
              <>
                <button
                  type="button"
                  className={`duel-chip-btn ${duel.attackerRiledStrikeArmed ? 'armed' : ''}`}
                  onClick={() => {
                    setManualHoldStageKey(currentMeleeStageKey);
                    onToggleMeleeRiledEffect('attacker', 'strike_d3');
                  }}
                >
                  {duel.attackerRiledStrikeArmed
                    ? '已装填 · 激怒+1D3重劈'
                    : '激怒+1D3重劈'}
                </button>
                <button
                  type="button"
                  className={`duel-chip-btn ${duel.attackerRiledIgnoreEnabled ? 'armed' : ''}`}
                  onClick={() => {
                    setManualHoldStageKey(currentMeleeStageKey);
                    onToggleMeleeRiledEffect('attacker', 'ignore_1d6');
                  }}
                >
                  {duel.attackerRiledIgnoreEnabled
                    ? '已装填 · 激怒免伤1D6'
                    : '激怒免伤1D6'}
                </button>
              </>
            )}
          {duel.stage === 'duel' &&
            !duel.finished &&
            onToggleMeleeRiledEffect &&
            defCanSpendRiled && (
              <>
                <button
                  type="button"
                  className={`duel-chip-btn ${duel.defenderRiledStrikeArmed ? 'armed' : ''}`}
                  onClick={() => {
                    setManualHoldStageKey(currentMeleeStageKey);
                    onToggleMeleeRiledEffect('defender', 'strike_d3');
                  }}
                >
                  {duel.defenderRiledStrikeArmed
                    ? '已装填 · 迎战+1D3重劈'
                    : '迎战+1D3重劈'}
                </button>
                <button
                  type="button"
                  className={`duel-chip-btn ${duel.defenderRiledIgnoreEnabled ? 'armed' : ''}`}
                  onClick={() => {
                    setManualHoldStageKey(currentMeleeStageKey);
                    onToggleMeleeRiledEffect('defender', 'ignore_1d6');
                  }}
                >
                  {duel.defenderRiledIgnoreEnabled
                    ? '已装填 · 迎战免伤1D6'
                    : '迎战免伤1D6'}
                </button>
              </>
            )}
          {showDirectLuckyGrotChip && (
            <button
              type="button"
              className="duel-chip-btn"
              disabled={humanTeam.cp < 1}
              onClick={() => {
                setManualHoldStageKey(currentMeleeStageKey);
                sfx.playStormOrBuff();
                onTriggerLuckyGrotMelee!(
                  luckyGrotDefReady ? 'defender' : 'attacker'
                );
              }}
            >
              走运屁精 (1CP)
            </button>
          )}
          {castablePloys.map((fp) => {
            const isLuckyGrot = fp.id === 'ploy_nobz_lucky_grot';
            const shortTag =
              fp.id === 'ploy_nobz_duff_up'
                ? '禁格挡'
                : fp.id === 'ploy_nobz_lucky_grot'
                ? '改最高骰'
                : fp.id === 'ploy_univ_go_to_ground'
                ? '隐蔽+遮蔽'
                : '';
            return (
              <button
                key={fp.id}
                type="button"
                className="duel-chip-btn"
                disabled={humanTeam.cp < fp.cpCost}
                title={fp.description}
                onClick={() => {
                  setManualHoldStageKey(currentMeleeStageKey);
                  sfx.playStormOrBuff();
                  if (isLuckyGrot && onTriggerLuckyGrotMelee) {
                    onTriggerLuckyGrotMelee(
                      luckyGrotDefReady ? 'defender' : 'attacker'
                    );
                  } else {
                    onQuickActivatePloy!(fp);
                  }
                }}
              >
                +{fp.name}
                {shortTag ? `(${shortTag})` : ''}·{fp.cpCost}CP
              </button>
            );
          })}
          {onQuickActivatePloy &&
            humanActiveAllPloys.map((ap) => (
              <span key={ap.id} className="duel-chip-tag" title={ap.description}>
                已生效 · {ap.name}
              </span>
            ))}
        </div>
      )}

      {/* 4. Primary Tactile Progression Button Row (44px) */}
      <div className="duel-action-footer">
        {duel.stage === 'confirm_target' && (
          <>
            <button
              id="cancel-melee-preview-btn"
              type="button"
              className="duel-cta-secondary"
              onClick={onCancelMeleePreview}
            >
              ↩ 取消
            </button>
            <button
              id="confirm-lock-melee-btn"
              type="button"
              className="duel-cta-primary"
              onClick={() => {
                sfx.playClick();
                onConfirmLockMelee();
              }}
            >
              拔刃接战 (-1AP)
            </button>
          </>
        )}

        {duel.stage === 'roll_attacker' && (
          <button
            id="roll-melee-attacker-btn"
            type="button"
            className="duel-cta-primary"
            onClick={() => {
              setAtkDoneKey(null);
              sfx.playDiceClatter(duel.atkExpectedDice);
              onRollMeleeAttacker();
            }}
          >
            投攻方骰 ({duel.atkExpectedDice} 颗)
          </button>
        )}

        {duel.stage === 'roll_defender' && (
          <button
            id="roll-melee-defender-btn"
            type="button"
            className="duel-cta-primary"
            disabled={!atkReady}
            onClick={() => {
              setDefDoneKey(null);
              sfx.playDiceClatter(duel.defExpectedDice);
              onRollMeleeDefender();
            }}
          >
            {!atkReady
              ? '攻方骰翻滚中...'
              : duel.luckyGrotUsedAtk || holdForManualConfirm
              ? `确认改骰结果 · 投防方骰 (${duel.defExpectedDice} 颗)`
              : `投防方骰 (${duel.defExpectedDice} 颗)`}
          </button>
        )}

        {duel.stage === 'duel' && !defReady && (
          <button type="button" className="duel-cta-primary" disabled>
            防方骰翻滚中...
          </button>
        )}

        {duel.stage === 'duel' && defReady && !duel.finished && (
          <button
            id="auto-finish-melee-btn"
            type="button"
            className="duel-cta-secondary"
            style={{ width: '100%', borderColor: '#f59e0b', color: '#fde68a' }}
            title={
              state.coachMode && duel.coachRecommendation
                ? duel.coachRecommendation.reason
                : undefined
            }
            onClick={() => {
              sfx.playSlash();
              onVisualBurst?.('strike', false);
              onAutoFinishMelee();
            }}
          >
            自动打完剩余拼刀
            {state.coachMode && duel.coachRecommendation
              ? ` · 教练建议: ${
                  duel.coachRecommendation.action === 'parry' ? '格挡' : '斩击'
                }`
              : ''}
          </button>
        )}

        {duel.stage === 'duel' && defReady && duel.finished && (
          <button
            id="finish-melee-btn"
            type="button"
            className="duel-cta-primary"
            onClick={() => {
              sfx.playClick();
              onCloseFinishedMelee();
            }}
          >
            结束拼刀结算
          </button>
        )}
      </div>
    </div>
  );
};
