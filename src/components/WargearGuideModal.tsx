import React, { useMemo, useState } from 'react';
import type { GameState, TeamSide } from '../types/game';
import {
  getEquipmentRichMeta,
  getZoneTokenRuleInfo,
} from '../data/equipment';
import {
  type KtGlossaryEntry,
  stripLeadingEmojiNoise,
} from '../data/ktGlossary';
import {
  KtOperativeCard,
  KtRuleFocusCard,
  KtTermText,
} from './KtDatacardSystem';

interface WargearGuideModalProps {
  state: GameState;
  focusSide?: TeamSide;
  onSelectOperative?: (uid: string) => void;
  onClose: () => void;
}

type MatchRefTab = 'my' | 'opp' | 'equipment';

function stripInlineEmojis(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\uFE0E\uFE0F]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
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

  const oppSide: TeamSide = activeSide === 'player' ? 'enemy' : 'player';
  const myTeam = activeSide === 'player' ? state.player : state.enemy;
  const oppTeam = activeSide === 'player' ? state.enemy : state.player;
  const myOps = useMemo(
    () => state.operatives.filter((o) => o.side === activeSide),
    [state.operatives, activeSide]
  );
  const oppOps = useMemo(
    () => state.operatives.filter((o) => o.side === oppSide),
    [state.operatives, oppSide]
  );

  const [subTab, setSubTab] = useState<MatchRefTab>('my');
  const [showEn, setShowEn] = useState(false);
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    const selectedInMy = myOps.find((o) => o.uid === state.selectedOperativeId);
    const defaultMy =
      selectedInMy ?? myOps.find((o) => o.hp > 0) ?? myOps[0];
    if (defaultMy) initial[defaultMy.uid] = true;
    const defaultOpp = oppOps.find((o) => o.hp > 0) ?? oppOps[0];
    if (defaultOpp) initial[defaultOpp.uid] = true;
    return initial;
  });
  const [eqRuleStack, setEqRuleStack] = useState<KtGlossaryEntry[]>([]);

  const activeEqRule =
    eqRuleStack.length > 0 ? eqRuleStack[eqRuleStack.length - 1] : null;

  const handleSelectEqTerm = (entry: KtGlossaryEntry) => {
    setEqRuleStack((prev) => {
      const top = prev.length > 0 ? prev[prev.length - 1] : null;
      if (top && top.id === entry.id) return [];
      return [...prev, entry];
    });
  };

  const currentOps = subTab === 'my' ? myOps : subTab === 'opp' ? oppOps : [];
  const currentTeam = subTab === 'opp' ? oppTeam : myTeam;

  const setAllCurrentOpsExpanded = (expanded: boolean) => {
    setExpandedMap((prev) => {
      const next = { ...prev };
      for (const op of currentOps) {
        next[op.uid] = expanded;
      }
      return next;
    });
  };

  const toggleOpExpanded = (uid: string) => {
    setExpandedMap((prev) => ({ ...prev, [uid]: !prev[uid] }));
  };

  const cleanMyRosterName = stripLeadingEmojiNoise(myTeam.roster.name);
  const cleanOppRosterName = stripLeadingEmojiNoise(oppTeam.roster.name);

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        id="wargear-guide-modal"
        className="kt-parchment-modal wargear-guide-modal ktcn-modal-shell"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="装备与特工专长说明"
        style={{
          background: 'var(--ktcn-surface)',
          color: 'var(--ktcn-ink)',
          border: '1px solid var(--ktcn-border)',
          outline: 'none',
          padding: '10px 12px 12px',
          maxWidth: 620,
        }}
      >
        {/* Top bar */}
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
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 15,
                fontWeight: 800,
                color: 'var(--ktcn-ink)',
                lineHeight: 1.25,
              }}
            >
              战局参考 · 双方数据卡与装备
            </div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--ktcn-ink-subtle)',
                marginTop: 2,
              }}
            >
              点击武器规则或规则词条可原地展开释义
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              flexShrink: 0,
            }}
          >
            {subTab !== 'equipment' && (
              <>
                <button
                  type="button"
                  onClick={() => setAllCurrentOpsExpanded(false)}
                  style={{
                    height: 26,
                    padding: '0 7px',
                    borderRadius: 4,
                    border: '1px solid var(--ktcn-border)',
                    background: 'var(--ktcn-surface-alt)',
                    color: 'var(--ktcn-ink-muted)',
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  全收
                </button>
                <button
                  type="button"
                  onClick={() => setAllCurrentOpsExpanded(true)}
                  style={{
                    height: 26,
                    padding: '0 7px',
                    borderRadius: 4,
                    border: '1px solid var(--ktcn-border)',
                    background: 'var(--ktcn-surface-alt)',
                    color: 'var(--ktcn-ink-muted)',
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  全展
                </button>
              </>
            )}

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
              id="close-wargear-guide-btn"
              type="button"
              onClick={onClose}
              title="关闭"
              aria-label="关闭战局参考"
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

        {/* Segmented bar: 我方小队 | 对方小队 | 携带装备 */}
        <div
          role="tablist"
          aria-label="战局参考分页"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 4,
            padding: 3,
            borderRadius: 6,
            background: 'var(--ktcn-surface-alt)',
            border: '1px solid var(--ktcn-hairline)',
            marginBottom: 10,
          }}
        >
          {(
            [
              { id: 'my' as const, label: `我方小队 (${myOps.length})` },
              { id: 'opp' as const, label: `对方小队 (${oppOps.length})` },
              { id: 'equipment' as const, label: '携带装备' },
            ] as const
          ).map((item) => {
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(item.id)}
                style={{
                  padding: '6px 8px',
                  borderRadius: 4,
                  border: active
                    ? '1px solid var(--ktcn-accent-border)'
                    : '1px solid transparent',
                  background: active ? 'var(--ktcn-surface)' : 'transparent',
                  color: active ? 'var(--ktcn-accent)' : 'var(--ktcn-ink-muted)',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* MY / OPP SQUAD LIVE DATACARDS */}
        {(subTab === 'my' || subTab === 'opp') && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 6,
                padding: '6px 10px',
                borderRadius: 6,
                background: 'var(--ktcn-surface-alt)',
                border: '1px solid var(--ktcn-hairline)',
                fontSize: 12,
                color: 'var(--ktcn-ink-muted)',
              }}
            >
              <strong style={{ color: 'var(--ktcn-ink)', fontWeight: 800 }}>
                {subTab === 'my' ? cleanMyRosterName : cleanOppRosterName}
              </strong>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                存活 {currentOps.filter((o) => o.hp > 0).length}/
                {currentOps.length} · 指令点 {currentTeam.cp} CP
              </span>
            </div>

            {currentOps.map((op) => {
              const canJumpSelect =
                subTab === 'my' &&
                Boolean(onSelectOperative) &&
                op.hp > 0 &&
                !op.activatedThisTurn &&
                state.phase === 'firefight' &&
                state.activeTurnSide === activeSide;

              return (
                <KtOperativeCard
                  key={op.uid}
                  template={op.template}
                  liveInstance={op}
                  factionLabel={
                    subTab === 'my' ? cleanMyRosterName : cleanOppRosterName
                  }
                  showEn={showEn}
                  collapsible
                  expanded={Boolean(expandedMap[op.uid])}
                  onToggleExpand={() => toggleOpExpanded(op.uid)}
                  headerAction={
                    canJumpSelect ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectOperative?.(op.uid);
                          onClose();
                        }}
                        style={{
                          padding: '3px 8px',
                          borderRadius: 4,
                          border: '1px solid var(--ktcn-accent-border)',
                          background: 'var(--ktcn-accent-soft-bg)',
                          color: 'var(--ktcn-accent-soft-ink)',
                          fontSize: 11.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        选中激活
                      </button>
                    ) : undefined
                  }
                />
              );
            })}
          </div>
        )}

        {/* EQUIPMENT & ACTIVE BATTLEFIELD ZONES */}
        {subTab === 'equipment' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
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
              />
            )}

            {/* My Team Equipment */}
            <section
              style={{
                border: '1px solid var(--ktcn-border)',
                borderRadius: 6,
                overflow: 'hidden',
                background: 'var(--ktcn-surface)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  background: 'var(--ktcn-surface-alt)',
                  borderBottom: '1px solid var(--ktcn-hairline)',
                  fontSize: 12,
                  fontWeight: 800,
                  color: 'var(--ktcn-ink)',
                }}
              >
                <span>我方携带装备 · {cleanMyRosterName}</span>
                <span style={{ color: 'var(--ktcn-ink-subtle)' }}>
                  {myTeam.equipment.length} 件
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  padding: '8px 10px',
                }}
              >
                {myTeam.equipment.length === 0 ? (
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--ktcn-ink-subtle)',
                    }}
                  >
                    未携带通用装备
                  </div>
                ) : (
                  myTeam.equipment.map((eqId) => {
                    const meta = getEquipmentRichMeta(eqId);
                    const used = myTeam.usedEquipmentIds.includes(eqId);
                    const cleanName = stripLeadingEmojiNoise(meta.card.name);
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
                              gap: 5,
                              flexWrap: 'wrap',
                            }}
                          >
                            <strong
                              style={{
                                fontSize: 13,
                                fontWeight: 800,
                                color: 'var(--ktcn-ink)',
                              }}
                            >
                              {cleanName}
                            </strong>
                            {showEn && meta.card.nameEn && (
                              <span className="ktcn-en-sub">
                                {meta.card.nameEn}
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 4 }}>
                            {meta.isActive ? (
                              <span className="ktcn-ap-badge">1AP</span>
                            ) : (
                              <span className="ktcn-usage-tag is-available">
                                常驻
                              </span>
                            )}
                            {meta.isActive && (
                              <span
                                className={`ktcn-usage-tag ${
                                  used ? 'is-used' : 'is-available'
                                }`}
                              >
                                {used ? '已用' : '可用'}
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
                          {meta.tagLabel} · {meta.shortSpec}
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
                            text={stripInlineEmojis(meta.card.summary)}
                            onSelectTerm={handleSelectEqTerm}
                            activeEntryId={activeEqRule?.id ?? null}
                          />
                        </p>

                        <p
                          style={{
                            margin: '4px 0 0',
                            fontSize: 11.5,
                            lineHeight: 1.48,
                            color: 'var(--ktcn-ink-muted)',
                          }}
                        >
                          使用方式：
                          <KtTermText
                            text={stripInlineEmojis(meta.howToUse)}
                            onSelectTerm={handleSelectEqTerm}
                            activeEntryId={activeEqRule?.id ?? null}
                          />
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Opponent Team Equipment */}
            <section
              style={{
                border: '1px solid var(--ktcn-border)',
                borderRadius: 6,
                overflow: 'hidden',
                background: 'var(--ktcn-surface)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  background: 'var(--ktcn-surface-alt)',
                  borderBottom: '1px solid var(--ktcn-hairline)',
                  fontSize: 12,
                  fontWeight: 800,
                  color: 'var(--ktcn-ink)',
                }}
              >
                <span>对方携带装备 · {cleanOppRosterName}</span>
                <span style={{ color: 'var(--ktcn-ink-subtle)' }}>
                  {oppTeam.equipment.length} 件
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  padding: '8px 10px',
                }}
              >
                {oppTeam.equipment.length === 0 ? (
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--ktcn-ink-subtle)',
                    }}
                  >
                    对方未携带通用装备
                  </div>
                ) : (
                  oppTeam.equipment.map((eqId) => {
                    const meta = getEquipmentRichMeta(eqId);
                    const used = oppTeam.usedEquipmentIds.includes(eqId);
                    const cleanName = stripLeadingEmojiNoise(meta.card.name);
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
                              gap: 5,
                              flexWrap: 'wrap',
                            }}
                          >
                            <strong
                              style={{
                                fontSize: 13,
                                fontWeight: 800,
                                color: 'var(--ktcn-ink)',
                              }}
                            >
                              {cleanName}
                            </strong>
                            {showEn && meta.card.nameEn && (
                              <span className="ktcn-en-sub">
                                {meta.card.nameEn}
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 4 }}>
                            {meta.isActive ? (
                              <span className="ktcn-ap-badge">1AP</span>
                            ) : (
                              <span className="ktcn-usage-tag is-available">
                                常驻
                              </span>
                            )}
                            {meta.isActive && (
                              <span
                                className={`ktcn-usage-tag ${
                                  used ? 'is-used' : 'is-available'
                                }`}
                              >
                                {used ? '已用' : '未用'}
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
                            text={stripInlineEmojis(meta.card.summary)}
                            onSelectTerm={handleSelectEqTerm}
                            activeEntryId={activeEqRule?.id ?? null}
                          />
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Active Battlefield Zone Tokens */}
            {state.zoneTokens.length > 0 && (
              <section
                style={{
                  border: '1px solid var(--ktcn-border)',
                  borderRadius: 6,
                  overflow: 'hidden',
                  background: 'var(--ktcn-surface)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    background: 'var(--ktcn-surface-alt)',
                    borderBottom: '1px solid var(--ktcn-hairline)',
                    fontSize: 12,
                    fontWeight: 800,
                    color: 'var(--ktcn-ink)',
                  }}
                >
                  <span>当前战场区域与信标</span>
                  <span style={{ color: 'var(--ktcn-ink-subtle)' }}>
                    {state.zoneTokens.length} 处
                  </span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    padding: '8px 10px',
                  }}
                >
                  {state.zoneTokens.map((z) => {
                    const zi = getZoneTokenRuleInfo(z);
                    return (
                      <div
                        key={z.id}
                        style={{
                          paddingBottom: 6,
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
                            marginBottom: 2,
                          }}
                        >
                          <strong style={{ fontSize: 13, fontWeight: 800 }}>
                            {stripLeadingEmojiNoise(zi.title)}
                          </strong>
                          <span className="ktcn-usage-tag is-available">
                            ({z.x.toFixed(1)}&quot;, {z.y.toFixed(1)}&quot;) ·{' '}
                            {zi.badge}
                          </span>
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
                            text={stripInlineEmojis(zi.desc)}
                            onSelectTerm={handleSelectEqTerm}
                            activeEntryId={activeEqRule?.id ?? null}
                          />
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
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
          返回战场
        </button>
      </div>
    </div>
  );
};
