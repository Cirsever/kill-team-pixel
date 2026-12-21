import React from 'react';
import type {
  EquipmentId,
  OperativeInstance,
  OperativeTemplate,
} from '../types/game';
import { WEAPON_RULE_META } from '../data/factions';
import {
  getEquipmentRichMeta,
  getUniqueActionRichMeta,
} from '../data/equipment';
import { getOperativeDataUrl } from '../renderer/pixelSprites';
import { PurityWaxSeal, WingedSkullCrest } from './ImperialCrests';

interface OperativeDetailModalProps {
  template: OperativeTemplate;
  liveInstance?: OperativeInstance | null;
  factionLabel: string;
  bannerColor: string;
  teamEquipment?: EquipmentId[];
  usedEquipmentIds?: EquipmentId[];
  onClose: () => void;
}

export const OperativeDetailModal: React.FC<OperativeDetailModalProps> = ({
  template,
  liveInstance,
  factionLabel,
  bannerColor,
  teamEquipment,
  usedEquipmentIds = [],
  onClose,
}) => {
  const hp = liveInstance ? liveInstance.hp : template.wounds;
  const maxHp = liveInstance ? liveInstance.maxHp : template.wounds;
  const ap = liveInstance ? liveInstance.ap : template.apl;
  const maxAp = liveInstance ? liveInstance.maxAp : template.apl;
  const order = liveInstance ? liveInstance.order : 'engage';
  const portraitUrl = getOperativeDataUrl(template, true);

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="角色详情"
      >
        <button
          id="close-datacard-btn"
          className="kt-modal-close-x"
          onClick={onClose}
          title="关闭"
        >
          ✕
        </button>

        {/* Winged Skull Crest + Crimson Header */}
        <WingedSkullCrest variant="skull" />
        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>角色数据卡 · DATACARD</span>
          <span className="kt-rivet-dot" />
          <PurityWaxSeal />
        </div>

        {/* Top Hero Layout */}
        <div className="kt-datacard-hero">
          <div className="kt-datacard-left-col">
            <div
              className="kt-faction-pennant"
              style={{ backgroundColor: bannerColor }}
            >
              <span>⚔️</span>
            </div>
            <div className="kt-sprite-showcase">
              <img
                src={portraitUrl}
                alt={template.name}
                className="kt-pixel-img kt-sprite-xl"
              />
            </div>
            <div
              className={`kt-order-pill ${
                order === 'engage' ? 'order-engage' : 'order-conceal'
              }`}
            >
              {order === 'engage' ? '▲ 交战命令' : '▼ 隐蔽命令'}
            </div>
            {(liveInstance?.riledTokens ?? 0) > 0 && (
              <div
                className="kt-order-pill"
                style={{
                  marginTop: 4,
                  background: '#7f1d1d',
                  borderColor: '#f59e0b',
                  color: '#fde68a',
                }}
              >
                😡 激怒 Riled ×{liveInstance?.riledTokens}
              </div>
            )}
          </div>

          <div className="kt-datacard-right-col">
            <div className="kt-datacard-faction-sub">
              {factionLabel} · {template.roleTag}
            </div>
            <h2 className="kt-datacard-title">{template.name}</h2>
            <div className="kt-datacard-en">{template.nameEn}</div>

            {/* HP Bar */}
            <div className="kt-stat-bar-row">
              <span className="kt-stat-bar-label">HP</span>
              <div className="kt-stat-bar-track">
                <div
                  className="kt-stat-bar-fill hp-fill"
                  style={{ width: `${Math.max(0, (hp / maxHp) * 100)}%` }}
                />
                <span className="kt-stat-bar-text">
                  {hp} / {maxHp} 伤 (Wounds)
                </span>
              </div>
            </div>

            {/* AP Bar */}
            <div className="kt-stat-bar-row">
              <span className="kt-stat-bar-label">AP</span>
              <div className="kt-stat-bar-track ap-track">
                <span className="kt-stat-bar-text">
                  {ap} / {maxAp} 行动点 (APL)
                </span>
                <div className="kt-ap-pips">
                  {Array.from({ length: maxAp }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`kt-ap-pip ${idx < ap ? 'active' : ''}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Tabletop Core Stats */}
            <div className="kt-tabletop-stat-chips">
              <span className="kt-mini-chip">🥾 移动 {template.move}"</span>
              <span className="kt-mini-chip">
                🛡️ 护甲 {template.save}+
                {template.invulnSave ? ` (${template.invulnSave}+无敌)` : ''}
              </span>
              <span className="kt-mini-chip">⭕ 底盘 {template.baseSize}</span>
            </div>
          </div>
        </div>

        {/* Weapons Section */}
        <div className="wg-section-header">⚔️ 携带主副武器 · WEAPONS</div>
        <div className="kt-datacard-section">
          {template.weapons.map((w) => (
            <div key={w.id} className="kt-weapon-box">
              <div className="kt-weapon-icon">
                {w.type === 'ranged' ? '🔫' : '⚔️'}
              </div>
              <div className="kt-weapon-body">
                <div className="kt-weapon-header">
                  <strong>{w.name}</strong>
                  <span className="kt-weapon-en">{w.nameEn}</span>
                </div>
                <div className="kt-weapon-stats-line">
                  <span>
                    {w.type === 'ranged'
                      ? w.range
                        ? `射程 ${w.range}"`
                        : '全图射程'
                      : '近战 (1")'}
                  </span>
                  <span>· {w.attacks} 骰</span>
                  <span>· {w.hit}+ 命中</span>
                  <span>
                    · 伤害 {w.dmgNormal}/{w.dmgCrit}(暴击)
                  </span>
                </div>
                {w.rules.length > 0 && (
                  <div className="kt-weapon-rules-wrap">
                    {w.rules.map((rk) => {
                      const meta = WEAPON_RULE_META[rk];
                      return (
                        <span
                          key={rk}
                          className="kt-rule-tag"
                          title={meta.desc}
                        >
                          {meta.label} ({meta.labelEn})：{meta.desc}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Passives & Unique 1AP Specialist Wargear Actions */}
        {(template.passives.length > 0 || template.uniqueActions.length > 0) && (
          <>
            <div className="wg-section-header">
              ⚡ 角色专属装备 · 诡雷与特技
            </div>
            <div className="kt-datacard-section">
              {template.uniqueActions.map((ua) => {
                const uaMeta = getUniqueActionRichMeta(ua);
                const usedBattle =
                  liveInstance?.usedOnceBattleActions.includes(ua.id) ?? false;
                const usedTurn =
                  liveInstance?.usedOnceTurnActions.includes(ua.id) ?? false;
                return (
                  <div key={ua.id} className="kt-ability-box active-skill">
                    <div className="kt-ability-head">
                      <span>
                        {uaMeta.icon} <strong>{ua.name}</strong> ({ua.nameEn})
                      </span>
                      <span className="kt-trigger-blue">
                        主动 · {ua.apCost} AP · {uaMeta.limitLabel}
                        {liveInstance
                          ? usedBattle
                            ? ' (已用完)'
                            : usedTurn
                            ? ' (本轮已用)'
                            : ' (可用)'
                          : ''}
                      </span>
                    </div>
                    <div className="wg-spec-chips">
                      <span className="wg-spec-chip accent">
                        {uaMeta.rangeLabel}
                      </span>
                      <span className="wg-spec-chip">
                        交火阶段点【⚙️ 交互】释放
                      </span>
                    </div>
                    <p className="kt-ability-desc">{ua.description}</p>
                    <div className="kt-coach-note">
                      📖 桌面提示：{ua.tabletopNote}
                    </div>
                  </div>
                );
              })}

              {template.passives.map((p) => (
                <div key={p.id} className="kt-ability-box">
                  <div className="kt-ability-head">
                    <span>
                      🛡️ <strong>{p.name}</strong>
                    </span>
                    <span className="kt-trigger-red">{p.triggerLabel}</span>
                  </div>
                  <p className="kt-ability-desc">{p.description}</p>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Team Universal Equipment Section — clarifies shared grenades/talismans! */}
        {teamEquipment && teamEquipment.length > 0 && (
          <>
            <div className="wg-section-header">
              🎒 小队携带通用装备（全队共享加成与投掷物）
            </div>
            <div className="kt-datacard-section">
              {teamEquipment.map((eqId) => {
                const meta = getEquipmentRichMeta(eqId);
                const isUsed = usedEquipmentIds.includes(eqId);
                const beastBlocked = template.isBeastOrDrone && meta.isActive;
                return (
                  <div key={eqId} className="kt-ability-box">
                    <div className="kt-ability-head">
                      <span>
                        {meta.card.icon} <strong>{meta.card.name}</strong>
                      </span>
                      <span
                        className={`wg-status-pill ${
                          beastBlocked
                            ? 'used'
                            : !meta.isActive
                            ? 'passive'
                            : isUsed
                            ? 'used'
                            : 'ready'
                        }`}
                      >
                        {beastBlocked
                          ? '猎犬/无人机不可投掷'
                          : !meta.isActive
                          ? '🟢 常驻生效'
                          : isUsed
                          ? '✓ 全队已用完'
                          : '✅ 可在【⚙️交互】使用'}
                      </span>
                    </div>
                    <div className="wg-spec-chips">
                      <span className="wg-spec-chip">{meta.tagLabel}</span>
                      <span className="wg-spec-chip accent">{meta.shortSpec}</span>
                    </div>
                    <p className="kt-ability-desc">{meta.card.summary}</p>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <button className="kt-yellow-cta" onClick={onClose}>
          <span>{liveInstance ? '✓ 返回战术地图' : '✓ 返回编队配置'}</span>
        </button>
      </div>
    </div>
  );
};
