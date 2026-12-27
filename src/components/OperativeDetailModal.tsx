import React, { useState } from 'react';
import type {
  EquipmentId,
  OperativeInstance,
  OperativeTemplate,
} from '../types/game';
import { getEquipmentRichMeta } from '../data/equipment';
import {
  type KtGlossaryEntry,
  stripLeadingEmojiNoise,
} from '../data/ktGlossary';
import {
  KtOperativeCard,
  KtRuleFocusCard,
  KtTermText,
} from './KtDatacardSystem';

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
  const [showEn, setShowEn] = useState(false);
  const [equipmentExpanded, setEquipmentExpanded] = useState(false);
  const [eqRuleStack, setEqRuleStack] = useState<KtGlossaryEntry[]>([]);

  const activeEqRule =
    eqRuleStack.length > 0 ? eqRuleStack[eqRuleStack.length - 1] : null;
  const cleanFactionLabel = stripLeadingEmojiNoise(factionLabel);
  const hasEquipment = Boolean(teamEquipment && teamEquipment.length > 0);

  const handleSelectEqTerm = (entry: KtGlossaryEntry) => {
    setEqRuleStack((prev) => {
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
        aria-label="角色详情"
        style={{
          background: 'var(--ktcn-surface)',
          color: 'var(--ktcn-ink)',
          border: '1px solid var(--ktcn-border)',
          outline: 'none',
          padding: '10px 12px 12px',
          maxWidth: 500,
        }}
      >
        {/* Slim editorial top bar */}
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
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              minWidth: 0,
              flex: '1 1 auto',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 3,
                height: 16,
                borderRadius: 2,
                backgroundColor: bannerColor || 'var(--ktcn-accent)',
                flexShrink: 0,
              }}
            />
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: 'var(--ktcn-ink-muted)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {cleanFactionLabel}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              aria-pressed={showEn}
              onClick={() => setShowEn((v) => !v)}
              style={{
                height: 26,
                padding: '0 8px',
                borderRadius: 4,
                border: showEn
                  ? '1px solid var(--ktcn-accent-border)'
                  : '1px solid var(--ktcn-border)',
                background: showEn
                  ? 'var(--ktcn-accent-soft-bg)'
                  : 'var(--ktcn-surface-alt)',
                color: showEn
                  ? 'var(--ktcn-accent-soft-ink)'
                  : 'var(--ktcn-ink-muted)',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
              title="切换中英对照显示"
            >
              {showEn ? '中' : 'EN'}
            </button>

            <button
              id="close-datacard-btn"
              type="button"
              onClick={onClose}
              title="关闭"
              aria-label="关闭角色详情"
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
        </div>

        {/* Core killteam.cn-inspired Operative Datacard */}
        <KtOperativeCard
          template={template}
          liveInstance={liveInstance}
          factionLabel={cleanFactionLabel}
          showEn={showEn}
        />

        {/* Collapsible Universal Team Equipment Footer Accordion */}
        {hasEquipment && teamEquipment && (
          <section
            style={{
              marginTop: 8,
              border: '1px solid var(--ktcn-border)',
              borderRadius: 6,
              background: 'var(--ktcn-surface)',
              overflow: 'hidden',
            }}
            aria-label="携带通用装备"
          >
            <button
              type="button"
              aria-expanded={equipmentExpanded}
              onClick={() => setEquipmentExpanded((v) => !v)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '7px 10px',
                border: 0,
                background: 'var(--ktcn-surface-alt)',
                color: 'var(--ktcn-ink)',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <span>携带通用装备 ({teamEquipment.length})</span>
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
                style={{ color: 'var(--ktcn-ink-subtle)', flexShrink: 0 }}
              >
                {equipmentExpanded ? (
                  <path
                    d="M3.5 10L8 5.5L12.5 10"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : (
                  <path
                    d="M3.5 6L8 10.5L12.5 6"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </svg>
            </button>

            {equipmentExpanded && (
              <div
                style={{
                  borderTop: '1px solid var(--ktcn-hairline)',
                  padding: '8px 10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                {activeEqRule && (
                  <KtRuleFocusCard
                    entry={activeEqRule}
                    canGoBack={eqRuleStack.length > 1}
                    onBack={() =>
                      setEqRuleStack((prev) =>
                        prev.length > 1 ? prev.slice(0, -1) : []
                      )
                    }
                    onClose={() => setEqRuleStack([])}
                    onSelectTerm={handleSelectEqTerm}
                    className="ktcn-inline-focus"
                  />
                )}

                {teamEquipment.map((eqId) => {
                  const meta = getEquipmentRichMeta(eqId);
                  const isUsed = usedEquipmentIds.includes(eqId);
                  const beastBlocked = template.isBeastOrDrone && meta.isActive;
                  const cleanEqName = stripLeadingEmojiNoise(meta.card.name);

                  return (
                    <div
                      key={eqId}
                      style={{
                        paddingBottom: 8,
                        borderBottom: '1px solid var(--ktcn-hairline)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: 6,
                          marginBottom: 3,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'baseline',
                            flexWrap: 'wrap',
                            gap: 5,
                          }}
                        >
                          <strong
                            style={{
                              fontSize: 13,
                              fontWeight: 800,
                              color: 'var(--ktcn-ink)',
                            }}
                          >
                            {cleanEqName}
                          </strong>
                          {showEn && meta.card.nameEn && (
                            <span className="ktcn-en-sub">
                              {meta.card.nameEn}
                            </span>
                          )}
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          {meta.isActive ? (
                            <span className="ktcn-ap-badge">1AP</span>
                          ) : (
                            <span className="ktcn-usage-tag is-available">
                              常驻
                            </span>
                          )}
                          {meta.isActive && isUsed && (
                            <span className="ktcn-usage-tag is-used">已用</span>
                          )}
                          {beastBlocked && (
                            <span className="ktcn-usage-tag is-used">
                              不可投掷
                            </span>
                          )}
                        </div>
                      </div>

                      <div
                        style={{
                          fontSize: 11.5,
                          color: 'var(--ktcn-ink-subtle)',
                          marginBottom: 3,
                        }}
                      >
                        {meta.shortSpec}
                      </div>

                      <p
                        style={{
                          margin: 0,
                          fontSize: 12.5,
                          lineHeight: 1.5,
                          color: 'var(--ktcn-ink)',
                        }}
                      >
                        <KtTermText
                          text={meta.card.summary}
                          onSelectTerm={handleSelectEqTerm}
                          activeEntryId={activeEqRule?.id ?? null}
                        />
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <button
          type="button"
          onClick={onClose}
          style={{
            marginTop: 10,
            width: '100%',
            padding: '8px 12px',
            borderRadius: 6,
            border: '1px solid var(--ktcn-border)',
            background: 'var(--ktcn-surface-alt)',
            color: 'var(--ktcn-ink)',
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {liveInstance ? '返回战术地图' : '返回编队配置'}
        </button>
      </div>
    </div>
  );
};
