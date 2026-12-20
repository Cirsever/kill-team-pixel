import React from 'react';
import type { GameState, TeamSide } from '../types/game';
import {
  getEquipmentRichMeta,
  getUniqueActionRichMeta,
  getZoneTokenRuleInfo,
} from '../data/equipment';
import { getOperativeDataUrl } from '../renderer/pixelSprites';
import { WingedSkullCrest } from './ImperialCrests';

interface WargearGuideModalProps {
  state: GameState;
  focusSide?: TeamSide;
  onSelectOperative?: (uid: string) => void;
  onClose: () => void;
}

export const WargearGuideModal: React.FC<WargearGuideModalProps> = ({
  state,
  focusSide,
  onSelectOperative,
  onClose,
}) => {
  const activeSide: TeamSide =
    focusSide ??
    ((state.mode === 'pvp' && state.activeTurnSide === 'enemy') ||
    (state.mode === 'online_pvp' && state.onlineRole === 'enemy')
      ? 'enemy'
      : 'player');

  const myTeam = activeSide === 'player' ? state.player : state.enemy;
  const oppTeam = activeSide === 'player' ? state.enemy : state.player;
  const myOps = state.operatives.filter((o) => o.side === activeSide);

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        id="wargear-guide-modal"
        className="kt-parchment-modal wargear-guide-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="装备与特工专长说明"
      >
        <button
          id="close-wargear-guide-btn"
          type="button"
          className="kt-modal-close-x"
          onClick={onClose}
          title="关闭"
        >
          ✕
        </button>

        <WingedSkullCrest variant="wargear" />
        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>装备 · 诡雷与专长说明 · WARGEAR INTEL</span>
          <span className="kt-rivet-dot" />
        </div>

        <p className="codex-lead" style={{ marginBottom: 10 }}>
          战锤 Kill Team 的道具分为两类：<strong>① 小队共享通用装备</strong>（如全队任意人形特工均可投掷 1 次的<strong>烟雾手雷</strong>）与<strong>② 特工专属装备特技</strong>（如仅限<strong>陷阱大师</strong>本人布设的<strong>电磁脉冲雷</strong>）。在交火阶段点击底部<strong>【⚙️ 交互】</strong>即可调用。
        </p>

        {/* 1. My Squad Universal Equipment (2 Cards) */}
        <div className="wg-section-header">
          🎒 我方携带通用装备（{myTeam.roster.name.split(' · ')[0]} · 共 {myTeam.equipment.length} 件）
        </div>
        <div className="kt-datacard-section">
          {myTeam.equipment.map((eqId) => {
            const meta = getEquipmentRichMeta(eqId);
            const used = myTeam.usedEquipmentIds.includes(eqId);
            return (
              <div key={eqId} className="kt-ability-box wargear-detail-card">
                <div className="kt-ability-head">
                  <span>
                    {meta.card.icon} <strong>{meta.card.name}</strong>{' '}
                    <span className="kt-weapon-en">({meta.card.nameEn})</span>
                  </span>
                  <span
                    className={`wg-status-pill ${
                      !meta.isActive
                        ? 'passive'
                        : used
                        ? 'used'
                        : 'ready'
                    }`}
                  >
                    {!meta.isActive
                      ? '🟢 常驻生效'
                      : used
                      ? '✓ 本局已用完'
                      : '✅ 可用 (1AP)'}
                  </span>
                </div>
                <div className="wg-spec-chips">
                  <span className="wg-spec-chip">{meta.tagLabel}</span>
                  <span className="wg-spec-chip accent">{meta.shortSpec}</span>
                </div>
                <p className="kt-ability-desc">{meta.card.summary}</p>
                <div className="wg-howto-box">
                  <strong>🕹️ 实战释放方式：</strong>
                  {meta.howToUse}
                </div>
                <div className="kt-coach-note">
                  📖 桌面规则：{meta.card.tabletopNote}
                </div>
              </div>
            );
          })}
        </div>

        {/* 2. Squad Operatives' Specialist Wargear / Traps / Skills */}
        <div className="wg-section-header">
          ⚡ 我方特工专属装备 · 诡雷与核心被动
        </div>
        <div className="kt-datacard-section">
          {myOps.map((op) => {
            const tpl = op.template;
            const hasSilent = tpl.weapons.some((w) => w.rules.includes('silent'));
            if (
              tpl.uniqueActions.length === 0 &&
              tpl.passives.length === 0 &&
              !hasSilent
            ) {
              return null;
            }
            const canJumpSelect =
              onSelectOperative &&
              op.hp > 0 &&
              !op.activatedThisTurn &&
              state.phase === 'firefight' &&
              state.activeTurnSide === activeSide;

            return (
              <div key={op.uid} className="kt-ability-box specialist-wg-card">
                <div className="specialist-wg-top">
                  <div className="specialist-wg-who">
                    <img
                      src={getOperativeDataUrl(tpl, true)}
                      alt={tpl.shortName}
                      className="kt-pixel-img specialist-wg-avatar"
                    />
                    <div>
                      <div className="specialist-wg-name">
                        <strong>{tpl.name}</strong>{' '}
                        <span className="kt-weapon-en">({tpl.roleTag})</span>
                      </div>
                      <div className="specialist-wg-state">
                        {op.hp <= 0
                          ? '💀 已阵亡'
                          : `HP ${op.hp}/${op.maxHp} · ${
                              op.activatedThisTurn ? '本轮已行动' : '待命可激活'
                            }`}
                      </div>
                    </div>
                  </div>
                  {canJumpSelect && (
                    <button
                      type="button"
                      className="ploy-cast-btn"
                      onClick={() => {
                        onSelectOperative(op.uid);
                        onClose();
                      }}
                    >
                      🎯 选中该特工
                    </button>
                  )}
                </div>

                {tpl.uniqueActions.map((ua) => {
                  const uaMeta = getUniqueActionRichMeta(ua);
                  const usedBattle = op.usedOnceBattleActions.includes(ua.id);
                  const usedTurn = op.usedOnceTurnActions.includes(ua.id);
                  return (
                    <div key={ua.id} className="specialist-sub-item active-ua">
                      <div className="kt-ability-head">
                        <span>
                          {uaMeta.icon} <strong>专属动作：{ua.name}</strong> ({ua.apCost} AP)
                        </span>
                        <span
                          className={`wg-status-pill ${
                            usedBattle || usedTurn || op.hp <= 0 ? 'used' : 'ready'
                          }`}
                        >
                          {op.hp <= 0
                            ? '不可用'
                            : usedBattle
                            ? '✓ 本局已用完'
                            : usedTurn
                            ? '✓ 本轮已用'
                            : `✅ ${uaMeta.limitLabel}`}
                        </span>
                      </div>
                      <div className="wg-spec-chips">
                        <span className="wg-spec-chip accent">{uaMeta.rangeLabel}</span>
                        <span className="wg-spec-chip">底部【⚙️ 交互】释放</span>
                      </div>
                      <p className="kt-ability-desc">{ua.description}</p>
                      <div className="kt-coach-note">📖 {ua.tabletopNote}</div>
                    </div>
                  );
                })}

                {tpl.passives.map((pas) => (
                  <div key={pas.id} className="specialist-sub-item">
                    <div className="kt-ability-head">
                      <span>
                        🛡️ <strong>专属被动：{pas.name}</strong>
                      </span>
                      <span className="kt-trigger-red">{pas.triggerLabel}</span>
                    </div>
                    <p className="kt-ability-desc">{pas.description}</p>
                  </div>
                ))}

                {!tpl.isBeastOrDrone &&
                  myTeam.equipment.some((e) => getEquipmentRichMeta(e).isActive) && (
                    <div className="specialist-shared-eq-hint">
                      🎒 该特工可调用小队共享装备：
                      {myTeam.equipment
                        .filter((e) => getEquipmentRichMeta(e).isActive)
                        .map((e) => {
                          const m = getEquipmentRichMeta(e);
                          const isUsed = myTeam.usedEquipmentIds.includes(e);
                          return `${m.card.icon}${m.card.name}${isUsed ? '(已用)' : '(可用)'}`;
                        })
                        .join('、')}
                    </div>
                  )}
              </div>
            );
          })}
        </div>

        {/* 3. Active Battlefield Zones / Mines + Enemy Equipment Intel */}
        <div className="wg-section-header">
          🗺️ 当前战场机关光环 & 敌方携带装备情报
        </div>
        <div className="kt-datacard-section">
          {state.zoneTokens.length > 0 &&
            state.zoneTokens.map((z) => {
              const zi = getZoneTokenRuleInfo(z);
              return (
                <div key={z.id} className="kt-ability-box">
                  <div className="kt-ability-head">
                    <strong>{zi.title}</strong>
                    <span className="kt-trigger-blue">
                      坐标({z.x.toFixed(1)}", {z.y.toFixed(1)}") · {zi.badge}
                    </span>
                  </div>
                  <p className="kt-ability-desc">{zi.desc}</p>
                </div>
              );
            })}

          <div className="kt-ability-box">
            <div className="kt-ability-head">
              <strong>🔴 敌方携带通用装备（{oppTeam.roster.name.split(' · ')[0]}）</strong>
              <span className="kt-trigger-red">公开军备情报</span>
            </div>
            {oppTeam.equipment.map((eqId) => {
              const meta = getEquipmentRichMeta(eqId);
              const used = oppTeam.usedEquipmentIds.includes(eqId);
              return (
                <div key={eqId} style={{ marginTop: 6 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                    {meta.card.icon} {meta.card.name}{' '}
                    <span style={{ color: used ? '#7b715e' : '#a82830' }}>
                      [{!meta.isActive ? '常驻生效' : used ? '已消耗' : '尚未使用'}]
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: '#474033', marginTop: 2 }}>
                    {meta.shortSpec} —— {meta.card.summary}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <button type="button" className="kt-yellow-cta" onClick={onClose}>
          <span>✓ 明晰装备与诡雷机制 · 返回战场</span>
        </button>
      </div>
    </div>
  );
};
