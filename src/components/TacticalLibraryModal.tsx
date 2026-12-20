import React, { useState } from 'react';
import type { KillzoneId, RosterVariantId } from '../types/game';
import { ALL_ROSTERS } from '../data/factions';
import { CRIT_OPS, KILLZONES, TABLETOP_CODEX, TAC_OPS } from '../data/missions';
import {
  MAP_TACTICAL_GUIDES,
  PREGAME_RITUAL_STEPS,
  ROSTER_TACTICAL_GUIDES,
  UNIVERSAL_PLOYS,
} from '../data/tactics';
import { KillzonePreviewSvg } from './KillzonePreviewSvg';
import { sfx } from '../engine/sfx';

export type TacticalLibraryTab = 'maps' | 'missions' | 'factions' | 'codex';

interface TacticalLibraryModalProps {
  initialTab?: TacticalLibraryTab;
  initialKillzoneId?: KillzoneId;
  initialRosterId?: RosterVariantId;
  onSelectKillzoneForBattle?: (killzoneId: KillzoneId) => void;
  onClose: () => void;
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
  const [tacArchFilter, setTacArchFilter] = useState<string>('all');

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

  const filteredTacOps =
    tacArchFilter === 'all'
      ? TAC_OPS
      : TAC_OPS.filter((t) => t.archetype === tacArchFilter);

  const switchTab = (next: TacticalLibraryTab) => {
    sfx.playClick();
    setTab(next);
  };

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal tactical-library-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="战区地图与战略战术档案馆"
      >
        <button className="kt-modal-close-x" onClick={onClose}>
          ✕
        </button>

        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>📚 战区地图与战略战术档案馆 · KT 局外研习室</span>
          <span className="kt-rivet-dot" />
        </div>

        {/* 4 Main Study Tabs */}
        <div className="tl-tabs-row">
          <button
            id="tl-tab-maps"
            type="button"
            className={`tl-tab-btn ${tab === 'maps' ? 'active' : ''}`}
            onClick={() => switchTab('maps')}
          >
            🗺️ 杀戮区地图 ({KILLZONES.length})
          </button>
          <button
            id="tl-tab-missions"
            type="button"
            className={`tl-tab-btn ${tab === 'missions' ? 'active' : ''}`}
            onClick={() => switchTab('missions')}
          >
            🎯 任务与开局流程
          </button>
          <button
            id="tl-tab-factions"
            type="button"
            className={`tl-tab-btn ${tab === 'factions' ? 'active' : ''}`}
            onClick={() => switchTab('factions')}
          >
            🏴 阵营战术与团策 ({ALL_ROSTERS.length})
          </button>
          <button
            id="tl-tab-codex"
            type="button"
            className={`tl-tab-btn ${tab === 'codex' ? 'active' : ''}`}
            onClick={() => switchTab('codex')}
          >
            📖 桌面规则速通
          </button>
        </div>

        {/* ==================== TAB 1: MAPS & TERRAIN STUDY ==================== */}
        {tab === 'maps' && (
          <div className="tl-body">
            <div className="tl-chip-selector">
              {KILLZONES.filter((kz) => kz.series !== 'armageddon' || kz.id === 'armageddon').map((kz) => {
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
                    <strong>{isAgGroup ? '哈米吉多顿（6图）' : kz.name}</strong>
                    <small>{isAgGroup ? 'D6：5 ~ 6 点 · 6 张地形' : (guide?.diceRange ?? '')}</small>
                  </button>
                );
              })}
            </div>

            {activeKillzone.series === 'armageddon' && (
              <div className="tl-armageddon-substrip">
                <span className="tl-substrip-label">🔥 选择哈米吉多顿官方 6 张地形布局：</span>
                {KILLZONES.filter((kz) => kz.series === 'armageddon').map((agKz) => (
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
                ))}
              </div>
            )}

            <div className="tl-map-grid">
              <div className="tl-map-canvas-col">
                <KillzonePreviewSvg killzone={activeKillzone} showLegend />
              </div>

              <div className="tl-map-info-col">
                <div className="tl-info-card">
                  <div className="tl-info-head">
                    <span className="tl-pill gold">{activeMapGuide.diceRange}</span>
                    <span className="tl-pill blue">{activeMapGuide.playstyleTag}</span>
                  </div>
                  <h3>{activeKillzone.name}</h3>
                  <div className="tl-en-sub">{activeKillzone.nameEn}</div>
                  <p>{activeKillzone.specialRuleSummary}</p>
                  <div className="kt-coach-note">📖 {activeKillzone.tabletopNote}</div>
                </div>

                <div className="tl-info-card">
                  <h4>🚀 开局 TP1 推荐思路</h4>
                  <p>{activeMapGuide.openingAdvice}</p>
                  <h4>🏢 1F / 2F 立体高低差提示</h4>
                  <p>{activeMapGuide.verticalRuleTip}</p>
                </div>

                <div className="tl-info-card">
                  <h4>🧭 三线目标点战术解析</h4>
                  <div className="tl-lanes-list">
                    {activeMapGuide.keyLanes.map((l) => (
                      <div key={l.lane} className="tl-lane-row">
                        <strong>{l.lane}</strong>
                        <span>{l.detail}</span>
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
                      <strong>🛡️ 反制要点：</strong>
                      {activeMapGuide.counterTip}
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
                    <span>✅ 选用【{activeKillzone.name}】前往开局配置</span>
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
              🎲 完整开局前投掷与准备流程（Approved Ops 6 步）
            </div>
            <div className="tl-ritual-grid">
              {PREGAME_RITUAL_STEPS.map((st) => (
                <div key={st.step} className="tl-ritual-card">
                  <div className="tl-ritual-top">
                    <span className="tl-step-badge">第 {st.step} 步</span>
                    <span className="tl-dice-pill">{st.diceLabel}</span>
                  </div>
                  <h4>
                    {st.title} <small>{st.titleEn}</small>
                  </h4>
                  <p>{st.summary}</p>
                  <div className="tl-why-tip">💡 {st.whyItMatters}</div>
                </div>
              ))}
            </div>

            <div className="tl-section-title" style={{ marginTop: 14 }}>
              🚩 全部主要任务卡 (Crit Ops · 最高 6VP)
            </div>
            <div className="tl-cards-2col">
              {CRIT_OPS.map((co) => (
                <div key={co.id} className="tl-op-card crit">
                  <div className="tl-op-head">
                    <strong>{co.name}</strong>
                    <span className="tl-pill gold">{co.nameEn}</span>
                  </div>
                  <div className="tl-op-action">
                    任务行动：{co.missionActionName ?? '自动计分'}
                  </div>
                  <p>{co.scoringRule}</p>
                  <div className="kt-coach-note">📖 {co.tabletopNote}</div>
                </div>
              ))}
            </div>

            <div className="tl-section-head-flex" style={{ marginTop: 14 }}>
              <div className="tl-section-title" style={{ margin: 0 }}>
                🃏 全部机密战术暗牌 (Tac Ops · 最高 6VP · 主攻押注最高 +3VP)
              </div>
              <div className="tl-filter-pills">
                {[
                  { id: 'all', label: '全部 (8)' },
                  { id: 'infiltration', label: '渗透' },
                  { id: 'seek_destroy', label: '搜寻歼灭' },
                  { id: 'recon', label: '侦察' },
                  { id: 'security', label: '防卫' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`tl-mini-filter ${tacArchFilter === f.id ? 'active' : ''}`}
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
                    <strong>{to.name}</strong>
                    <span className="tl-pill blue">{to.archetypeName}</span>
                  </div>
                  <p>
                    <strong>亮牌条件：</strong>
                    {to.revealCondition}
                  </p>
                  <p>
                    <strong>得分规则：</strong>
                    {to.scoringDesc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ==================== TAB 3: FACTIONS, DOCTRINES & PLOYS ==================== */}
        {tab === 'factions' && (
          <div className="tl-body">
            <div className="tl-chip-selector wrap">
              {ALL_ROSTERS.map((r) => (
                <button
                  key={r.id}
                  id={`tl-roster-chip-${r.id}`}
                  type="button"
                  className={`tl-chip-btn ${selectedRosterId === r.id ? 'active' : ''}`}
                  onClick={() => {
                    sfx.playClick();
                    setSelectedRosterId(r.id);
                  }}
                >
                  <strong>
                    {r.badgeIcon} {r.name}
                  </strong>
                  <small>{r.operatives.length} 人编制</small>
                </button>
              ))}
            </div>

            <div className="tl-info-card">
              <div className="tl-info-head">
                <span className="tl-pill gold">{activeRosterGuide.difficultyLabel}</span>
                {activeRosterGuide.archetypeBadges.map((b) => (
                  <span key={b} className="tl-pill blue">
                    {b}
                  </span>
                ))}
              </div>
              <h3>
                {activeRoster.badgeIcon} {activeRoster.name} · {activeRoster.factionRuleTitle}
              </h3>
              <p>{activeRoster.factionRuleDesc}</p>
              <div className="tl-tactic-tri">
                <div>
                  <strong>🚀 TP1 开局思路：</strong>
                  <span>{activeRosterGuide.openingPlan}</span>
                </div>
                <div>
                  <strong>🔥 核心连招：</strong>
                  <span>{activeRosterGuide.coreCombo}</span>
                </div>
                <div>
                  <strong>🛡️ 对战反制：</strong>
                  <span>{activeRosterGuide.counterTip}</span>
                </div>
              </div>
            </div>

            {activeRoster.subOptions && activeRoster.subOptions.length > 0 && (
              <>
                <div className="tl-section-title" style={{ marginTop: 10 }}>
                  ⚙️ 初始教条 / 印记 / 氏族 / 哲学（局前可选，局内战略阶段可切换）
                </div>
                <div className="tl-cards-2col">
                  {activeRoster.subOptions.map((opt) => (
                    <div key={opt.id} className="tl-op-card">
                      <strong>{opt.name}</strong>
                      <p>{opt.description}</p>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="tl-section-title" style={{ marginTop: 10 }}>
              🏳️ {activeRoster.name} 专属团策 ({activeRoster.ploys.length} 张)
            </div>
            <div className="tl-cards-2col">
              {activeRoster.ploys.map((p) => (
                <div key={p.id} className={`tl-op-card ${p.type}`}>
                  <div className="tl-op-head">
                    <strong>
                      {p.name} <small>({p.cpCost} CP)</small>
                    </strong>
                    <span
                      className={`ploy-type-badge ${
                        p.type === 'strategy' ? 'strat' : 'firefight'
                      }`}
                    >
                      {p.type === 'strategy' ? '战略团策' : '交火团策'}
                    </span>
                  </div>
                  <p>{p.description}</p>
                  <div className="kt-coach-note">📖 {p.tabletopNote}</div>
                </div>
              ))}
            </div>

            <div className="tl-section-title" style={{ marginTop: 10 }}>
              🛡️ KT 通用核心战术指令（全阵营均可携带叠加 · {UNIVERSAL_PLOYS.length} 张）
            </div>
            <div className="tl-cards-2col">
              {UNIVERSAL_PLOYS.map((p) => (
                <div key={p.id} className={`tl-op-card ${p.type}`}>
                  <div className="tl-op-head">
                    <strong>
                      {p.name} <small>({p.cpCost} CP)</small>
                    </strong>
                    <span
                      className={`ploy-type-badge ${
                        p.type === 'strategy' ? 'strat' : 'firefight'
                      }`}
                    >
                      {p.type === 'strategy' ? '通用战略' : '通用交火'}
                    </span>
                  </div>
                  <p>{p.description}</p>
                  <div className="kt-coach-note">📖 {p.tabletopNote}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ==================== TAB 4: TABLETOP CODEX ==================== */}
        {tab === 'codex' && (
          <div className="tl-body">
            <p className="codex-lead">
              本游戏每一项操作均严格对应现行 <strong>Warhammer 40,000: Kill Team (三版 / Approved Ops)</strong> 桌面机制——熟悉这里的小队专长与走位后，拿起模型与英寸尺即可直接上桌对战！
            </p>
            <div className="codex-entries-list">
              {TABLETOP_CODEX.map((entry, idx) => (
                <div key={idx} className="codex-entry-card">
                  <div className="codex-entry-head">
                    <span className="codex-badge">{entry.badge}</span>
                    <strong>{entry.title}</strong>
                  </div>
                  <div className="codex-row">
                    <span className="codex-tag game">🎮 电子版操作</span>
                    <span>{entry.gameRule}</span>
                  </div>
                  <div className="codex-row">
                    <span className="codex-tag table">🎲 实体桌面对照</span>
                    <span>{entry.tabletopRule}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <button
          id="close-tactical-library-btn"
          className="kt-yellow-cta"
          onClick={onClose}
        >
          <span>关闭档案馆 · 返回指挥界面</span>
        </button>
      </div>
    </div>
  );
};
