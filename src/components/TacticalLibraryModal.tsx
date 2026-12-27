import React, { useMemo, useState } from 'react';
import type { KillzoneId, PloyCard, RosterVariantId } from '../types/game';
import { ALL_ROSTERS } from '../data/factions';
import { EQUIPMENT_CARDS, getEquipmentRichMeta } from '../data/equipment';
import {
  KT_GLOSSARY_ENTRIES,
  type KtGlossaryEntry,
  stripLeadingEmojiNoise,
} from '../data/ktGlossary';
import { getFactionEquipmentPool } from '../data/loadouts';
import { CRIT_OPS, KILLZONES, TABLETOP_CODEX, TAC_OPS } from '../data/missions';
import {
  MAP_TACTICAL_GUIDES,
  PREGAME_RITUAL_STEPS,
  ROSTER_TACTICAL_GUIDES,
  UNIVERSAL_PLOYS,
} from '../data/tactics';
import {
  KtOperativeCard,
  KtRuleFocusCard,
  KtTermText,
} from './KtDatacardSystem';
import { KillzonePreviewSvg } from './KillzonePreviewSvg';
import { sfx } from '../engine/sfx';

export type TacticalLibraryTab = 'maps' | 'missions' | 'factions' | 'codex';
type FactionSubTab = 'operatives' | 'rules' | 'ploys' | 'equipment';
type AppendixFilter = 'all' | 'weapon_rule' | 'core_rule';

interface TacticalLibraryModalProps {
  initialTab?: TacticalLibraryTab;
  initialKillzoneId?: KillzoneId;
  initialRosterId?: RosterVariantId;
  onSelectKillzoneForBattle?: (killzoneId: KillzoneId) => void;
  onClose: () => void;
}

function stripInlineEmojis(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\uFE0E\uFE0F]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export const TacticalLibraryModal: React.FC<TacticalLibraryModalProps> = ({
  initialTab = 'maps',
  initialKillzoneId = 'volkus',
  initialRosterId = 'sw_wolf_scouts',
  onSelectKillzoneForBattle,
  onClose,
}) => {
  const [tab, setTab] = useState<TacticalLibraryTab>(initialTab);
  const [selectedKzId, setSelectedKzId] = useState<KillzoneId>(initialKillzoneId);
  const [selectedRosterId, setSelectedRosterId] =
    useState<RosterVariantId>(initialRosterId);
  const [factionSubTab, setFactionSubTab] =
    useState<FactionSubTab>('operatives');
  const [showEn, setShowEn] = useState(false);
  const [tacArchFilter, setTacArchFilter] = useState<string>('all');

  const initialRoster =
    ALL_ROSTERS.find((r) => r.id === initialRosterId) ?? ALL_ROSTERS[0];
  const [expandedOpIds, setExpandedOpIds] = useState<Record<string, boolean>>(
    () => {
      const firstId = initialRoster.operatives[0]?.templateId;
      return firstId ? { [firstId]: true } : {};
    }
  );

  // Shared term drilldown stack for Rules / Ploys / Equipment sub-tabs
  const [factionRuleStack, setFactionRuleStack] = useState<KtGlossaryEntry[]>(
    []
  );

  // Glossary Appendix state (tab === 'codex')
  const [appendixFilter, setAppendixFilter] = useState<AppendixFilter>('all');
  const [selectedGlossaryId, setSelectedGlossaryId] = useState<string | null>(
    null
  );
  const [codexRuleStack, setCodexRuleStack] = useState<KtGlossaryEntry[]>([]);

  const activeKillzone =
    KILLZONES.find((k) => k.id === selectedKzId) ?? KILLZONES[0];
  const activeMapGuide =
    MAP_TACTICAL_GUIDES.find((g) => g.killzoneId === selectedKzId) ??
    MAP_TACTICAL_GUIDES[0];

  const activeRoster =
    ALL_ROSTERS.find((r) => r.id === selectedRosterId) ?? ALL_ROSTERS[0];
  const activeRosterGuide =
    ROSTER_TACTICAL_GUIDES.find((g) => g.rosterId === selectedRosterId) ??
    ROSTER_TACTICAL_GUIDES[0];

  const factionEquipmentPool = useMemo(
    () => getFactionEquipmentPool(activeRoster.factionId),
    [activeRoster.factionId]
  );

  const strategyPloys = useMemo(
    () => activeRoster.ploys.filter((p) => p.type === 'strategy'),
    [activeRoster.ploys]
  );
  const firefightPloys = useMemo(
    () => activeRoster.ploys.filter((p) => p.type === 'firefight'),
    [activeRoster.ploys]
  );

  const allGlossaryEntries = useMemo(
    () => Object.values(KT_GLOSSARY_ENTRIES),
    []
  );
  const weaponGlossaryCount = useMemo(
    () =>
      allGlossaryEntries.filter((e) => e.category === 'weapon_rule').length,
    [allGlossaryEntries]
  );
  const coreGlossaryCount = useMemo(
    () => allGlossaryEntries.filter((e) => e.category === 'core_rule').length,
    [allGlossaryEntries]
  );
  const filteredGlossaryEntries = useMemo(() => {
    if (appendixFilter === 'all') return allGlossaryEntries;
    return allGlossaryEntries.filter((e) => e.category === appendixFilter);
  }, [allGlossaryEntries, appendixFilter]);

  const filteredTacOps =
    tacArchFilter === 'all'
      ? TAC_OPS
      : TAC_OPS.filter((t) => t.archetype === tacArchFilter);

  const activeFactionRule =
    factionRuleStack.length > 0
      ? factionRuleStack[factionRuleStack.length - 1]
      : null;
  const activeCodexRule =
    codexRuleStack.length > 0
      ? codexRuleStack[codexRuleStack.length - 1]
      : null;

  const switchTab = (next: TacticalLibraryTab) => {
    sfx.playClick();
    setTab(next);
  };

  const handleSelectRoster = (rosterId: RosterVariantId) => {
    sfx.playClick();
    setSelectedRosterId(rosterId);
    const nextRoster =
      ALL_ROSTERS.find((r) => r.id === rosterId) ?? ALL_ROSTERS[0];
    const leaderId = nextRoster.operatives[0]?.templateId;
    setExpandedOpIds(leaderId ? { [leaderId]: true } : {});
    setFactionRuleStack([]);
  };

  const handleExpandAllOps = () => {
    sfx.playClick();
    const next: Record<string, boolean> = {};
    for (const op of activeRoster.operatives) {
      next[op.templateId] = true;
    }
    setExpandedOpIds(next);
  };

  const handleCollapseAllOps = () => {
    sfx.playClick();
    setExpandedOpIds({});
  };

  const handleToggleOp = (templateId: string) => {
    setExpandedOpIds((prev) => ({
      ...prev,
      [templateId]: !prev[templateId],
    }));
  };

  const handleSelectFactionTerm = (entry: KtGlossaryEntry) => {
    setFactionRuleStack((prev) => {
      const top = prev.length > 0 ? prev[prev.length - 1] : null;
      if (top && top.id === entry.id) return [];
      return [...prev, entry];
    });
  };

  const handleSelectCodexTerm = (entry: KtGlossaryEntry) => {
    setSelectedGlossaryId(entry.id);
    if (appendixFilter !== 'all' && entry.category !== appendixFilter) {
      setAppendixFilter('all');
    }
    setCodexRuleStack((prev) => {
      const top = prev.length > 0 ? prev[prev.length - 1] : null;
      if (top && top.id === entry.id) return prev;
      return [...prev, entry];
    });
  };

  const renderPloyEditorialCard = (p: PloyCard, showTypeTag = false) => {
    const cleanName = stripLeadingEmojiNoise(p.name);
    return (
      <article
        key={p.id}
        style={{
          border: '1px solid var(--ktcn-border)',
          borderRadius: 6,
          background: 'var(--ktcn-surface)',
          padding: '8px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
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
                fontSize: 13.5,
                fontWeight: 800,
                color: 'var(--ktcn-ink)',
              }}
            >
              {cleanName}
            </strong>
            {showEn && p.nameEn && (
              <span className="ktcn-en-sub">{p.nameEn}</span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {showTypeTag && (
              <span
                className={`ktcn-status-pill ${
                  p.type === 'strategy' ? 'is-conceal' : 'is-engage'
                }`}
              >
                {p.type === 'strategy' ? '战略' : '交火'}
              </span>
            )}
            <span className="ktcn-ap-badge">{p.cpCost}CP</span>
          </div>
        </div>
        <p
          style={{
            margin: 0,
            fontSize: 12.5,
            lineHeight: 1.55,
            color: 'var(--ktcn-ink)',
          }}
        >
          <KtTermText
            text={stripInlineEmojis(p.description)}
            onSelectTerm={handleSelectFactionTerm}
            activeEntryId={activeFactionRule?.id ?? null}
          />
        </p>
        {p.tabletopNote && (
          <div
            style={{
              fontSize: 11.5,
              lineHeight: 1.48,
              color: 'var(--ktcn-ink-subtle)',
              paddingTop: 4,
              borderTop: '1px dashed var(--ktcn-hairline)',
            }}
          >
            <KtTermText
              text={stripInlineEmojis(p.tabletopNote)}
              onSelectTerm={handleSelectFactionTerm}
              activeEntryId={activeFactionRule?.id ?? null}
            />
          </div>
        )}
      </article>
    );
  };

  const cleanActiveRosterName = stripLeadingEmojiNoise(activeRoster.name);

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal tactical-library-modal ktcn-modal-shell"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="战区地图与战略战术档案馆"
        style={{
          background: 'var(--ktcn-surface)',
          color: 'var(--ktcn-ink)',
          border: '1px solid var(--ktcn-border)',
          outline: 'none',
          padding: '10px 14px 14px',
        }}
      >
        {/* Slim editorial modal header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            paddingBottom: 8,
            borderBottom: '1px solid var(--ktcn-hairline)',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 16,
                fontWeight: 800,
                color: 'var(--ktcn-ink)',
                lineHeight: 1.25,
              }}
            >
              战区地图与小队档案馆
            </div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--ktcn-ink-subtle)',
                marginTop: 1,
              }}
            >
              全编制数据卡 · 武器与核心词条附录 · 杀戮区地形解析
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭档案馆"
            title="关闭"
            style={{
              width: 28,
              height: 28,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 4,
              border: '1px solid var(--ktcn-border)',
              background: 'var(--ktcn-surface-alt)',
              color: 'var(--ktcn-ink)',
              fontSize: 14,
              fontWeight: 800,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        </div>

        {/* 4 Main Study Tabs */}
        <div
          className="tl-tabs-row"
          style={{
            borderBottom: '1px solid var(--ktcn-hairline)',
            margin: '8px 0 10px',
            paddingBottom: 8,
          }}
        >
          <button
            id="tl-tab-maps"
            type="button"
            className={`tl-tab-btn ${tab === 'maps' ? 'active' : ''}`}
            onClick={() => switchTab('maps')}
          >
            杀戮区地图 ({KILLZONES.length})
          </button>
          <button
            id="tl-tab-missions"
            type="button"
            className={`tl-tab-btn ${tab === 'missions' ? 'active' : ''}`}
            onClick={() => switchTab('missions')}
          >
            任务与流程
          </button>
          <button
            id="tl-tab-factions"
            type="button"
            className={`tl-tab-btn ${tab === 'factions' ? 'active' : ''}`}
            onClick={() => switchTab('factions')}
          >
            小队数据卡 ({ALL_ROSTERS.length})
          </button>
          <button
            id="tl-tab-codex"
            type="button"
            className={`tl-tab-btn ${tab === 'codex' ? 'active' : ''}`}
            onClick={() => switchTab('codex')}
          >
            词条与总规则
          </button>
        </div>

        {/* ==================== TAB 1: MAPS & TERRAIN STUDY ==================== */}
        {tab === 'maps' && (
          <div className="tl-body">
            <div className="tl-chip-selector">
              {KILLZONES.filter(
                (kz) => kz.series !== 'armageddon' || kz.id === 'armageddon'
              ).map((kz) => {
                const isAgGroup = kz.id === 'armageddon';
                const isActive = isAgGroup
                  ? activeKillzone.series === 'armageddon'
                  : selectedKzId === kz.id;
                const guide = MAP_TACTICAL_GUIDES.find(
                  (g) => g.killzoneId === kz.id
                );
                return (
                  <button
                    key={kz.id}
                    id={`tl-map-chip-${kz.id}`}
                    type="button"
                    className={`tl-chip-btn ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      sfx.playClick();
                      setSelectedKzId(kz.id);
                    }}
                  >
                    <strong>
                      {isAgGroup
                        ? '哈米吉多顿（6图）'
                        : stripLeadingEmojiNoise(kz.name)}
                    </strong>
                    <small>
                      {isAgGroup
                        ? 'D6：5 ~ 6 点 · 6 张地形'
                        : stripInlineEmojis(guide?.diceRange ?? '')}
                    </small>
                  </button>
                );
              })}
            </div>

            {activeKillzone.series === 'armageddon' && (
              <div className="tl-armageddon-substrip">
                <span className="tl-substrip-label">
                  选择哈米吉多顿 6 张地形布局：
                </span>
                {KILLZONES.filter((kz) => kz.series === 'armageddon').map(
                  (agKz) => (
                    <button
                      key={agKz.id}
                      id={`tl-ag-map-${agKz.mapNumber ?? 1}`}
                      type="button"
                      className={`armageddon-submap-pill ${
                        selectedKzId === agKz.id ? 'active' : ''
                      }`}
                      onClick={() => {
                        sfx.playClick();
                        setSelectedKzId(agKz.id);
                      }}
                    >
                      Map {agKz.mapNumber ?? 1}
                    </button>
                  )
                )}
              </div>
            )}

            <div className="tl-map-grid">
              <div className="tl-map-canvas-col">
                <KillzonePreviewSvg killzone={activeKillzone} showLegend />
              </div>

              <div className="tl-map-info-col">
                <div className="tl-info-card">
                  <div className="tl-info-head">
                    <span className="tl-pill gold">
                      {stripInlineEmojis(activeMapGuide.diceRange)}
                    </span>
                    <span className="tl-pill blue">
                      {stripInlineEmojis(activeMapGuide.playstyleTag)}
                    </span>
                  </div>
                  <h3>{stripLeadingEmojiNoise(activeKillzone.name)}</h3>
                  <div className="tl-en-sub">{activeKillzone.nameEn}</div>
                  <p>{stripInlineEmojis(activeKillzone.specialRuleSummary)}</p>
                  <div className="kt-coach-note">
                    {stripInlineEmojis(activeKillzone.tabletopNote)}
                  </div>
                </div>

                <div className="tl-info-card">
                  <h4>开局 TP1 推荐思路</h4>
                  <p>{stripInlineEmojis(activeMapGuide.openingAdvice)}</p>
                  <h4>1F / 2F 立体高低差提示</h4>
                  <p>{stripInlineEmojis(activeMapGuide.verticalRuleTip)}</p>
                </div>

                <div className="tl-info-card">
                  <h4>三线目标点战术解析</h4>
                  <div className="tl-lanes-list">
                    {activeMapGuide.keyLanes.map((l) => (
                      <div key={l.lane} className="tl-lane-row">
                        <strong>{stripLeadingEmojiNoise(l.lane)}</strong>
                        <span>{stripInlineEmojis(l.detail)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="tl-info-card">
                  <div className="tl-meta-row">
                    <span>
                      <strong>优势推荐队伍：</strong>
                      {activeMapGuide.bestFactions.join(' / ')}
                    </span>
                  </div>
                  <div className="tl-meta-row" style={{ marginTop: 4 }}>
                    <span>
                      <strong>反制要点：</strong>
                      {stripInlineEmojis(activeMapGuide.counterTip)}
                    </span>
                  </div>
                </div>

                {onSelectKillzoneForBattle && (
                  <button
                    id="tl-pick-map-battle-btn"
                    type="button"
                    className="kt-yellow-cta"
                    onClick={() => {
                      sfx.playClick();
                      onSelectKillzoneForBattle(activeKillzone.id);
                      onClose();
                    }}
                  >
                    <span>
                      选用【{stripLeadingEmojiNoise(activeKillzone.name)}】前往开局配置
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: MISSIONS & PRE-GAME RITUAL ==================== */}
        {tab === 'missions' && (
          <div className="tl-body">
            <div className="tl-section-title">
              完整开局前投掷与准备流程（Approved Ops 6 步）
            </div>
            <div className="tl-ritual-grid">
              {PREGAME_RITUAL_STEPS.map((st) => (
                <div key={st.step} className="tl-ritual-card">
                  <div className="tl-ritual-top">
                    <span className="tl-step-badge">第 {st.step} 步</span>
                    <span className="tl-dice-pill">
                      {stripInlineEmojis(st.diceLabel)}
                    </span>
                  </div>
                  <h4>
                    {stripLeadingEmojiNoise(st.title)}{' '}
                    <small>{st.titleEn}</small>
                  </h4>
                  <p>{stripInlineEmojis(st.summary)}</p>
                  <div className="tl-why-tip">
                    要点：{stripInlineEmojis(st.whyItMatters)}
                  </div>
                </div>
              ))}
            </div>

            <div className="tl-section-title" style={{ marginTop: 14 }}>
              全部主要任务卡 (Crit Ops · 最高 6VP)
            </div>
            <div className="tl-cards-2col">
              {CRIT_OPS.map((co) => (
                <div key={co.id} className="tl-op-card crit">
                  <div className="tl-op-head">
                    <strong>{stripLeadingEmojiNoise(co.name)}</strong>
                    <span className="tl-pill gold">{co.nameEn}</span>
                  </div>
                  <div className="tl-op-action">
                    任务行动：{co.missionActionName ?? '自动计分'}
                  </div>
                  <p>{stripInlineEmojis(co.scoringRule)}</p>
                  <div className="kt-coach-note">
                    {stripInlineEmojis(co.tabletopNote)}
                  </div>
                </div>
              ))}
            </div>

            <div className="tl-section-head-flex" style={{ marginTop: 14 }}>
              <div className="tl-section-title" style={{ margin: 0 }}>
                全部机密战术暗牌 (Tac Ops · 最高 6VP · 主攻押注最高 +3VP)
              </div>
              <div className="tl-filter-pills">
                {[
                  { id: 'all', label: `全部 (${TAC_OPS.length})` },
                  { id: 'infiltration', label: '渗透' },
                  { id: 'seek_destroy', label: '搜寻歼灭' },
                  { id: 'recon', label: '侦察' },
                  { id: 'security', label: '防卫' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`tl-mini-filter ${
                      tacArchFilter === f.id ? 'active' : ''
                    }`}
                    onClick={() => {
                      sfx.playClick();
                      setTacArchFilter(f.id);
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="tl-cards-2col">
              {filteredTacOps.map((to) => (
                <div key={to.id} className="tl-op-card tac">
                  <div className="tl-op-head">
                    <strong>{stripLeadingEmojiNoise(to.name)}</strong>
                    <span className="tl-pill blue">{to.archetypeName}</span>
                  </div>
                  <p>
                    <strong>亮牌条件：</strong>
                    {stripInlineEmojis(to.revealCondition)}
                  </p>
                  <p>
                    <strong>得分规则：</strong>
                    {stripInlineEmojis(to.scoringDesc)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ==================== TAB 3: TEAM DATACARDS (4-SUB-TAB) ==================== */}
        {tab === 'factions' && (
          <div className="tl-body">
            {/* Clean Roster Selector Strip */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              {ALL_ROSTERS.map((r) => {
                const isSelected = selectedRosterId === r.id;
                const cleanName = stripLeadingEmojiNoise(r.name);
                return (
                  <button
                    key={r.id}
                    id={`tl-roster-chip-${r.id}`}
                    type="button"
                    onClick={() => handleSelectRoster(r.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'baseline',
                      gap: 5,
                      padding: '5px 10px',
                      borderRadius: 5,
                      border: isSelected
                        ? '1.5px solid var(--ktcn-accent-border)'
                        : '1px solid var(--ktcn-border)',
                      background: isSelected
                        ? 'var(--ktcn-accent-soft-bg)'
                        : 'var(--ktcn-surface-alt)',
                      color: isSelected
                        ? 'var(--ktcn-accent-soft-ink)'
                        : 'var(--ktcn-ink)',
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <span>{cleanName}</span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: isSelected
                          ? 'var(--ktcn-accent)'
                          : 'var(--ktcn-ink-subtle)',
                      }}
                    >
                      {r.operatives.length}人
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Sticky 4-Sub-Tab Bar: 特工 | 规则 | 计谋 | 装备 + 全收/全展 + EN/中 */}
            <div
              style={{
                position: 'sticky',
                top: -10,
                zIndex: 8,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                padding: '7px 8px',
                borderRadius: 6,
                background: 'var(--ktcn-surface)',
                border: '1px solid var(--ktcn-border)',
                boxShadow: '0 2px 6px rgba(15, 23, 42, 0.06)',
              }}
            >
              <div
                role="tablist"
                aria-label="小队参考分页"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  flexWrap: 'wrap',
                }}
              >
                {(
                  [
                    {
                      id: 'operatives' as const,
                      label: `特工 (${activeRoster.operatives.length})`,
                    },
                    { id: 'rules' as const, label: '规则' },
                    {
                      id: 'ploys' as const,
                      label: `计谋 (${activeRoster.ploys.length})`,
                    },
                    {
                      id: 'equipment' as const,
                      label: `装备 (${factionEquipmentPool.length})`,
                    },
                  ] as const
                ).map((st) => {
                  const active = factionSubTab === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        sfx.playClick();
                        setFactionSubTab(st.id);
                      }}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 4,
                        border: active
                          ? '1px solid var(--ktcn-accent-border)'
                          : '1px solid transparent',
                        background: active
                          ? 'var(--ktcn-accent-soft-bg)'
                          : 'transparent',
                        color: active
                          ? 'var(--ktcn-accent-soft-ink)'
                          : 'var(--ktcn-ink-muted)',
                        fontSize: 12.5,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  flexShrink: 0,
                }}
              >
                {factionSubTab === 'operatives' && (
                  <>
                    <button
                      type="button"
                      onClick={handleCollapseAllOps}
                      style={{
                        height: 26,
                        padding: '0 8px',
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
                      onClick={handleExpandAllOps}
                      style={{
                        height: 26,
                        padding: '0 8px',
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
                  onClick={() => {
                    sfx.playClick();
                    setShowEn((v) => !v);
                  }}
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
              </div>
            </div>

            {/* SUB-TAB 1: 特工 (Single-column stack of collapsible KtOperativeCard) */}
            {factionSubTab === 'operatives' && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  maxWidth: 680,
                  width: '100%',
                  margin: '0 auto',
                }}
              >
                {activeRoster.operatives.map((op) => (
                  <KtOperativeCard
                    key={`${activeRoster.id}-${op.templateId}`}
                    template={op}
                    factionLabel={cleanActiveRosterName}
                    showEn={showEn}
                    collapsible
                    expanded={Boolean(expandedOpIds[op.templateId])}
                    onToggleExpand={() => handleToggleOp(op.templateId)}
                  />
                ))}
              </div>
            )}

            {/* SUB-TAB 2: 规则 */}
            {factionSubTab === 'rules' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {activeFactionRule && (
                  <KtRuleFocusCard
                    entry={activeFactionRule}
                    canGoBack={factionRuleStack.length > 1}
                    onBack={() =>
                      setFactionRuleStack((prev) =>
                        prev.length > 1 ? prev.slice(0, -1) : []
                      )
                    }
                    onClose={() => setFactionRuleStack([])}
                    onSelectTerm={handleSelectFactionTerm}
                  />
                )}

                <section
                  style={{
                    border: '1px solid var(--ktcn-border)',
                    borderRadius: 6,
                    background: 'var(--ktcn-surface)',
                    padding: '10px 12px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 6,
                      marginBottom: 6,
                    }}
                  >
                    <h3
                      style={{
                        margin: 0,
                        fontSize: 15,
                        fontWeight: 800,
                        color: 'var(--ktcn-ink)',
                      }}
                    >
                      {cleanActiveRosterName} ·{' '}
                      {stripLeadingEmojiNoise(activeRoster.factionRuleTitle)}
                    </h3>
                    <div
                      style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}
                    >
                      <span className="ktcn-ap-badge">
                        {stripInlineEmojis(activeRosterGuide.difficultyLabel)}
                      </span>
                      {activeRosterGuide.archetypeBadges.map((b) => (
                        <span key={b} className="ktcn-status-pill is-conceal">
                          {stripInlineEmojis(b)}
                        </span>
                      ))}
                    </div>
                  </div>

                  <p
                    style={{
                      margin: 0,
                      fontSize: 13,
                      lineHeight: 1.58,
                      color: 'var(--ktcn-ink)',
                    }}
                  >
                    <KtTermText
                      text={stripInlineEmojis(activeRoster.factionRuleDesc)}
                      onSelectTerm={handleSelectFactionTerm}
                      activeEntryId={activeFactionRule?.id ?? null}
                    />
                  </p>
                </section>

                {activeRoster.subOptions &&
                  activeRoster.subOptions.length > 0 && (
                    <section
                      style={{
                        border: '1px solid var(--ktcn-border)',
                        borderRadius: 6,
                        background: 'var(--ktcn-surface)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          padding: '6px 12px',
                          background: 'var(--ktcn-surface-alt)',
                          borderBottom: '1px solid var(--ktcn-hairline)',
                          fontSize: 12,
                          fontWeight: 800,
                          color: 'var(--ktcn-ink)',
                        }}
                      >
                        {stripLeadingEmojiNoise(
                          activeRoster.subOptionsTitle ?? '阵营子选项'
                        )}
                      </div>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns:
                            'repeat(auto-fit, minmax(220px, 1fr))',
                          gap: 8,
                          padding: 10,
                        }}
                      >
                        {activeRoster.subOptions.map((opt) => (
                          <div
                            key={opt.id}
                            style={{
                              border: '1px solid var(--ktcn-hairline)',
                              borderRadius: 5,
                              background: 'var(--ktcn-surface-alt)',
                              padding: '8px 10px',
                            }}
                          >
                            <strong
                              style={{
                                display: 'block',
                                fontSize: 13,
                                fontWeight: 800,
                                color: 'var(--ktcn-ink)',
                                marginBottom: 4,
                              }}
                            >
                              {stripLeadingEmojiNoise(opt.name)}
                            </strong>
                            <p
                              style={{
                                margin: 0,
                                fontSize: 12.5,
                                lineHeight: 1.5,
                                color: 'var(--ktcn-ink-muted)',
                              }}
                            >
                              <KtTermText
                                text={stripInlineEmojis(opt.description)}
                                onSelectTerm={handleSelectFactionTerm}
                                activeEntryId={activeFactionRule?.id ?? null}
                              />
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                {/* Compact Tactical Summary: 开局思路 / 核心联动 / 反制要点 */}
                <section
                  style={{
                    border: '1px solid var(--ktcn-border)',
                    borderRadius: 6,
                    background: 'var(--ktcn-surface)',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      color: 'var(--ktcn-ink-subtle)',
                    }}
                  >
                    战术简析
                  </div>
                  <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>
                    <strong style={{ color: 'var(--ktcn-accent)' }}>
                      开局思路：
                    </strong>
                    <KtTermText
                      text={stripInlineEmojis(activeRosterGuide.openingPlan)}
                      onSelectTerm={handleSelectFactionTerm}
                      activeEntryId={activeFactionRule?.id ?? null}
                    />
                  </div>
                  <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>
                    <strong style={{ color: 'var(--ktcn-accent)' }}>
                      核心联动：
                    </strong>
                    <KtTermText
                      text={stripInlineEmojis(activeRosterGuide.coreCombo)}
                      onSelectTerm={handleSelectFactionTerm}
                      activeEntryId={activeFactionRule?.id ?? null}
                    />
                  </div>
                  <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>
                    <strong style={{ color: 'var(--ktcn-accent)' }}>
                      反制要点：
                    </strong>
                    <KtTermText
                      text={stripInlineEmojis(activeRosterGuide.counterTip)}
                      onSelectTerm={handleSelectFactionTerm}
                      activeEntryId={activeFactionRule?.id ?? null}
                    />
                  </div>
                </section>
              </div>
            )}

            {/* SUB-TAB 3: 计谋 */}
            {factionSubTab === 'ploys' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {activeFactionRule && (
                  <KtRuleFocusCard
                    entry={activeFactionRule}
                    canGoBack={factionRuleStack.length > 1}
                    onBack={() =>
                      setFactionRuleStack((prev) =>
                        prev.length > 1 ? prev.slice(0, -1) : []
                      )
                    }
                    onClose={() => setFactionRuleStack([])}
                    onSelectTerm={handleSelectFactionTerm}
                  />
                )}

                <section
                  style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                      fontWeight: 800,
                      color: 'var(--ktcn-ink)',
                    }}
                  >
                    <span>战略计谋</span>
                    <span className="ktcn-usage-tag is-available">
                      {strategyPloys.length} 项
                    </span>
                  </div>
                  <div className="tl-cards-2col">
                    {strategyPloys.map((p) => renderPloyEditorialCard(p))}
                  </div>
                </section>

                <section
                  style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                      fontWeight: 800,
                      color: 'var(--ktcn-ink)',
                    }}
                  >
                    <span>交火计谋</span>
                    <span className="ktcn-status-pill is-engage">
                      {firefightPloys.length} 项
                    </span>
                  </div>
                  <div className="tl-cards-2col">
                    {firefightPloys.map((p) => renderPloyEditorialCard(p))}
                  </div>
                </section>

                <section
                  style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                      fontWeight: 800,
                      color: 'var(--ktcn-ink)',
                    }}
                  >
                    <span>通用核心计谋</span>
                    <span className="ktcn-usage-tag is-used">
                      {UNIVERSAL_PLOYS.length} 项
                    </span>
                  </div>
                  <div className="tl-cards-2col">
                    {UNIVERSAL_PLOYS.map((p) =>
                      renderPloyEditorialCard(p, true)
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* SUB-TAB 4: 装备 */}
            {factionSubTab === 'equipment' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {activeFactionRule && (
                  <KtRuleFocusCard
                    entry={activeFactionRule}
                    canGoBack={factionRuleStack.length > 1}
                    onBack={() =>
                      setFactionRuleStack((prev) =>
                        prev.length > 1 ? prev.slice(0, -1) : []
                      )
                    }
                    onClose={() => setFactionRuleStack([])}
                    onSelectTerm={handleSelectFactionTerm}
                  />
                )}

                {/* Faction Exclusive Equipment */}
                <section
                  style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                      fontWeight: 800,
                      color: 'var(--ktcn-ink)',
                    }}
                  >
                    <span>阵营专属装备</span>
                    <span className="ktcn-usage-tag is-available">
                      {factionEquipmentPool.length} 项
                    </span>
                  </div>
                  <div className="tl-cards-2col">
                    {factionEquipmentPool.map((item) => (
                      <article
                        key={item.id}
                        style={{
                          border: '1px solid var(--ktcn-border)',
                          borderRadius: 6,
                          background: 'var(--ktcn-surface)',
                          padding: '8px 10px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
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
                              {stripLeadingEmojiNoise(item.name)}
                            </strong>
                            {showEn && item.nameEn && (
                              <span className="ktcn-en-sub">{item.nameEn}</span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <span className="ktcn-ap-badge">
                              {item.epCost}EP
                            </span>
                            {item.extraUniqueAction ? (
                              <span className="ktcn-ap-badge">
                                {item.extraUniqueAction.apCost}AP
                              </span>
                            ) : (
                              <span className="ktcn-usage-tag is-available">
                                常驻
                              </span>
                            )}
                          </div>
                        </div>

                        <div
                          style={{
                            fontSize: 11.5,
                            color: 'var(--ktcn-ink-subtle)',
                          }}
                        >
                          {stripInlineEmojis(item.shortEffect)}
                        </div>

                        <p
                          style={{
                            margin: 0,
                            fontSize: 12.5,
                            lineHeight: 1.52,
                            color: 'var(--ktcn-ink)',
                          }}
                        >
                          <KtTermText
                            text={stripInlineEmojis(item.detailDesc)}
                            onSelectTerm={handleSelectFactionTerm}
                            activeEntryId={activeFactionRule?.id ?? null}
                          />
                        </p>
                      </article>
                    ))}
                  </div>
                </section>

                {/* Universal Equipment */}
                <section
                  style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                      fontWeight: 800,
                      color: 'var(--ktcn-ink)',
                    }}
                  >
                    <span>通用装备</span>
                    <span className="ktcn-usage-tag is-used">
                      {EQUIPMENT_CARDS.length} 项
                    </span>
                  </div>
                  <div className="tl-cards-2col">
                    {EQUIPMENT_CARDS.map((card) => {
                      const meta = getEquipmentRichMeta(card.id);
                      return (
                        <article
                          key={card.id}
                          style={{
                            border: '1px solid var(--ktcn-border)',
                            borderRadius: 6,
                            background: 'var(--ktcn-surface)',
                            padding: '8px 10px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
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
                                {stripLeadingEmojiNoise(card.name)}
                              </strong>
                              {showEn && card.nameEn && (
                                <span className="ktcn-en-sub">
                                  {card.nameEn}
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <span className="ktcn-ap-badge">1EP</span>
                              {meta.isActive ? (
                                <span className="ktcn-ap-badge">1AP</span>
                              ) : (
                                <span className="ktcn-usage-tag is-available">
                                  常驻
                                </span>
                              )}
                            </div>
                          </div>

                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--ktcn-ink-subtle)',
                            }}
                          >
                            {meta.shortSpec}
                          </div>

                          <p
                            style={{
                              margin: 0,
                              fontSize: 12.5,
                              lineHeight: 1.52,
                              color: 'var(--ktcn-ink)',
                            }}
                          >
                            <KtTermText
                              text={stripInlineEmojis(card.summary)}
                              onSelectTerm={handleSelectFactionTerm}
                              activeEntryId={activeFactionRule?.id ?? null}
                            />
                          </p>
                        </article>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 4: KEYWORD APPENDIX & CORE CODEX ==================== */}
        {tab === 'codex' && (
          <div className="tl-body">
            {/* Keyword & Weapon Rule Appendix */}
            <section
              style={{
                border: '1px solid var(--ktcn-border)',
                borderRadius: 6,
                background: 'var(--ktcn-surface)',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div>
                  <h3
                    style={{
                      margin: 0,
                      fontSize: 14.5,
                      fontWeight: 800,
                      color: 'var(--ktcn-ink)',
                    }}
                  >
                    武器规则与核心词条附录
                  </h3>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--ktcn-ink-subtle)',
                      marginTop: 2,
                    }}
                  >
                    点击词条卡片高亮定位，点击正文下划线词条支持连续跳转查阅
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    flexWrap: 'wrap',
                  }}
                >
                  {(
                    [
                      {
                        id: 'all' as const,
                        label: `全部词条 (${allGlossaryEntries.length})`,
                      },
                      {
                        id: 'weapon_rule' as const,
                        label: `武器规则 (${weaponGlossaryCount})`,
                      },
                      {
                        id: 'core_rule' as const,
                        label: `核心规则 (${coreGlossaryCount})`,
                      },
                    ] as const
                  ).map((f) => {
                    const active = appendixFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          sfx.playClick();
                          setAppendixFilter(f.id);
                        }}
                        style={{
                          padding: '4px 9px',
                          borderRadius: 4,
                          border: active
                            ? '1px solid var(--ktcn-accent-border)'
                            : '1px solid var(--ktcn-border)',
                          background: active
                            ? 'var(--ktcn-accent-soft-bg)'
                            : 'var(--ktcn-surface-alt)',
                          color: active
                            ? 'var(--ktcn-accent-soft-ink)'
                            : 'var(--ktcn-ink-muted)',
                          fontSize: 11.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeCodexRule && (
                <KtRuleFocusCard
                  entry={activeCodexRule}
                  canGoBack={codexRuleStack.length > 1}
                  onBack={() =>
                    setCodexRuleStack((prev) => {
                      const next = prev.length > 1 ? prev.slice(0, -1) : [];
                      setSelectedGlossaryId(
                        next.length > 0 ? next[next.length - 1].id : null
                      );
                      return next;
                    })
                  }
                  onClose={() => {
                    setCodexRuleStack([]);
                    setSelectedGlossaryId(null);
                  }}
                  onSelectTerm={handleSelectCodexTerm}
                />
              )}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  gap: 8,
                }}
              >
                {filteredGlossaryEntries.map((entry) => {
                  const isSelected = selectedGlossaryId === entry.id;
                  return (
                    <article
                      key={entry.id}
                      data-appendix-id={entry.id}
                      onClick={() => {
                        setSelectedGlossaryId((cur) =>
                          cur === entry.id ? null : entry.id
                        );
                      }}
                      style={{
                        border: isSelected
                          ? '2px solid var(--ktcn-accent-border)'
                          : '1px solid var(--ktcn-hairline)',
                        borderRadius: 6,
                        background: isSelected
                          ? 'var(--ktcn-focus-bg)'
                          : 'var(--ktcn-surface-alt)',
                        padding: isSelected ? '7px 9px' : '8px 10px',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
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
                              fontSize: 13.5,
                              fontWeight: 800,
                              color: 'var(--ktcn-ink)',
                            }}
                          >
                            {entry.titleZh}
                          </strong>
                          <span className="ktcn-en-sub">{entry.titleEn}</span>
                        </div>
                        <span
                          className={`ktcn-status-pill ${
                            entry.category === 'weapon_rule'
                              ? 'is-engage'
                              : 'is-conceal'
                          }`}
                        >
                          {entry.category === 'weapon_rule'
                            ? '武器规则'
                            : '核心规则'}
                        </span>
                      </div>

                      <p
                        style={{
                          margin: 0,
                          fontSize: 12.5,
                          lineHeight: 1.52,
                          color: 'var(--ktcn-ink)',
                        }}
                      >
                        <KtTermText
                          text={entry.summaryZh}
                          onSelectTerm={handleSelectCodexTerm}
                          activeEntryId={selectedGlossaryId}
                        />
                      </p>

                      {entry.detailZh && (
                        <p
                          style={{
                            margin: 0,
                            paddingTop: 4,
                            borderTop: '1px dashed var(--ktcn-hairline)',
                            fontSize: 11.5,
                            lineHeight: 1.48,
                            color: 'var(--ktcn-ink-muted)',
                          }}
                        >
                          <KtTermText
                            text={entry.detailZh}
                            onSelectTerm={handleSelectCodexTerm}
                            activeEntryId={selectedGlossaryId}
                          />
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>

            {/* Tabletop Codex Overview */}
            <div
              style={{
                fontSize: 13.5,
                fontWeight: 800,
                color: 'var(--ktcn-ink)',
                marginTop: 4,
              }}
            >
              总规则与实体桌面对照
            </div>
            <p
              style={{
                margin: 0,
                fontSize: 12.5,
                lineHeight: 1.55,
                color: 'var(--ktcn-ink-muted)',
              }}
            >
              本游戏各项规则严格对应现行{' '}
              <strong>Warhammer 40,000: Kill Team (三版 / Approved Ops)</strong>{' '}
              桌面机制，熟悉后即可直接上手实体桌面战棋对战。
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {TABLETOP_CODEX.map((entry, idx) => (
                <article
                  key={idx}
                  style={{
                    border: '1px solid var(--ktcn-border)',
                    borderRadius: 6,
                    background: 'var(--ktcn-surface)',
                    padding: '9px 11px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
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
                        onSelectTerm={handleSelectCodexTerm}
                        activeEntryId={selectedGlossaryId}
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
                        onSelectTerm={handleSelectCodexTerm}
                        activeEntryId={selectedGlossaryId}
                      />
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}

        <button
          id="close-tactical-library-btn"
          type="button"
          className="kt-yellow-cta"
          onClick={onClose}
        >
          <span>关闭档案馆 · 返回指挥界面</span>
        </button>
      </div>
    </div>
  );
};
