import React from 'react';
import type { OperativeInstance, OperativeTemplate } from '../types/game';
import { WEAPON_RULE_META } from '../data/factions';
import { getOperativeDataUrl } from '../renderer/pixelSprites';

interface OperativeDetailModalProps {
  template: OperativeTemplate;
  liveInstance?: OperativeInstance | null;
  factionLabel: string;
  bannerColor: string;
  onClose: () => void;
}

export const OperativeDetailModal: React.FC<OperativeDetailModalProps> = ({
  template,
  liveInstance,
  factionLabel,
  bannerColor,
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

        {/* Winged Skull Crest + Crimson Header (homage to image.png) */}
        <div className="kt-winged-skull">🪽 💀 🪽</div>
        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>角色数据卡 · DATACARD</span>
          <span className="kt-rivet-dot" />
          <span className="kt-purity-seal" title="帝皇纯洁印记">💮</span>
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

        {/* Passives & Unique 1AP Actions */}
        {(template.passives.length > 0 || template.uniqueActions.length > 0) && (
          <div className="kt-datacard-section">
            {template.passives.map((p) => (
              <div key={p.id} className="kt-ability-box">
                <div className="kt-ability-head">
                  <span>🛡️ <strong>{p.name}</strong></span>
                  <span className="kt-trigger-red">{p.triggerLabel}</span>
                </div>
                <p className="kt-ability-desc">{p.description}</p>
              </div>
            ))}
            {template.uniqueActions.map((ua) => (
              <div key={ua.id} className="kt-ability-box active-skill">
                <div className="kt-ability-head">
                  <span>⚡ <strong>{ua.name}</strong> ({ua.nameEn})</span>
                  <span className="kt-trigger-blue">主动 · {ua.apCost} AP</span>
                </div>
                <p className="kt-ability-desc">{ua.description}</p>
                <div className="kt-coach-note">📖 桌面提示：{ua.tabletopNote}</div>
              </div>
            ))}
          </div>
        )}

        <button
          id="datacard-return-btn"
          className="kt-yellow-cta"
          onClick={onClose}
        >
          <span>返回战场</span>
        </button>
      </div>
    </div>
  );
};
