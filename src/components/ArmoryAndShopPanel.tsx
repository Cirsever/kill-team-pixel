import React, { useMemo, useState } from 'react';
import type {
  FactionId,
  OperativeTemplate,
  OrderState,
  RosterDefinition,
  RosterVariantId,
  SquadCustomConfig,
  WeaponProfile,
} from '../types/game';
import { ALL_ROSTERS, FACTION_GROUPS } from '../data/factions';
import {
  MAX_PERSONAL_EP,
  applySquadCustomizationsToRoster,
  getAvailablePersonalWargearForOperative,
  getOperativeWeaponOptions,
  getPersonalWargearById,
  getTotalSpentPersonalEp,
} from '../data/loadouts';
import {
  type CommanderAccountProfile,
  type CosmeticEquipCategory,
  DEFAULT_OWNED_COSMETIC_IDS,
  equipCosmeticOnProfile,
  getQuickPlayPresetForRoster,
  isRosterUnlocked,
  purchaseCosmeticWithGold,
  purchaseRosterWithGold,
  saveRosterLoadoutPreset,
} from '../data/commanderProgression';
import {
  COMBAT_VFX_STYLES,
  type CosmeticCategory,
  DEFAULT_SKIN_ID,
  MAP_THEMES,
  PEDESTAL_STYLES,
  ROSTER_UNLOCK_CATALOG,
  TEAM_SKINS,
  TOTAL_COLLECTIBLE_COSMETICS,
  getCombatVfxStyleById,
  getMapThemeById,
  getPedestalStyleById,
  getTeamSkinById,
} from '../data/cosmetics';
import {
  getFactionEmblemDataUrl,
  getOperativeDataUrl,
} from '../renderer/pixelSprites';
import {
  type KtGlossaryEntry,
  getRangeRuleGlossaryEntry,
  getWeaponRuleGlossaryEntry,
  stripLeadingEmojiNoise,
} from '../data/ktGlossary';
import { KtRuleFocusCard, KtTermText } from './KtDatacardSystem';
import './kt-datacard.css';
import { PixelD6Cube } from './PixelDiceRoller';
import { sfx } from '../engine/sfx';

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

export type ArmorySubTab = 'recruit' | 'cosmetics' | 'loadouts';

export interface ArmoryAndShopPanelProps {
  profile: CommanderAccountProfile;
  selectedRosterId: RosterVariantId;
  onSelectActiveRoster: (rosterId: RosterVariantId) => void;
  onUpdateProfile: (next: CommanderAccountProfile) => void;
  onInspectOperative: (
    template: OperativeTemplate,
    roster: RosterDefinition
  ) => void;
  onOpenRosterInLibrary: (rosterId: RosterVariantId) => void;
  initialSubTab?: ArmorySubTab;
}

/**
 * Cleanly maps cosmetics.ts CosmeticCategory ('combat_vfx') onto
 * commanderProgression.ts CosmeticEquipCategory ('vfx').
 */
function mapCosmeticCategoryToEquipCategory(
  category: CosmeticCategory
): CosmeticEquipCategory {
  return category === 'combat_vfx' ? 'vfx' : category;
}

/**
 * Pure helper executing Gold purchase + immediate equip for any cosmetic category.
 */
function purchaseAndEquipCosmetic(
  profile: CommanderAccountProfile,
  category: CosmeticCategory,
  cosmeticId: string,
  priceGold: number,
  factionId?: FactionId,
  nowMs?: number
): {
  ok: boolean;
  profile: CommanderAccountProfile;
  purchased: boolean;
  error?: string;
} {
  const equipCat = mapCosmeticCategoryToEquipCategory(category);
  const alreadyOwned =
    DEFAULT_OWNED_COSMETIC_IDS.includes(cosmeticId) ||
    profile.ownedCosmeticIds.includes(cosmeticId);

  let working = profile;
  let purchased = false;

  if (!alreadyOwned) {
    const buyRes = purchaseCosmeticWithGold(profile, cosmeticId, priceGold, nowMs);
    if (!buyRes.ok) {
      return {
        ok: false,
        profile,
        purchased: false,
        error: buyRes.error,
      };
    }
    working = buyRes.profile;
    purchased = true;
  }

  const eqRes = equipCosmeticOnProfile(
    working,
    equipCat,
    cosmeticId,
    factionId,
    nowMs
  );
  if (!eqRes.ok) {
    return {
      ok: false,
      profile: working,
      purchased,
      error: eqRes.error,
    };
  }

  return {
    ok: true,
    profile: eqRes.profile,
    purchased,
  };
}

export const ArmoryAndShopPanel: React.FC<ArmoryAndShopPanelProps> = ({
  profile,
  selectedRosterId,
  onSelectActiveRoster,
  onUpdateProfile,
  onInspectOperative,
  onOpenRosterInLibrary,
  initialSubTab = 'recruit',
}) => {
  const [subTab, setSubTab] = useState<ArmorySubTab>(initialSubTab);
  const [toast, setToast] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(
    null
  );

  // Sub-tab 1: Expanded Datacards & Ploys preview drawer (works for locked teams!)
  const [previewPloysRosterId, setPreviewPloysRosterId] =
    useState<RosterVariantId | null>(null);
  const [armoryRuleStack, setArmoryRuleStack] = useState<KtGlossaryEntry[]>([]);
  const activeArmoryRule =
    armoryRuleStack.length > 0
      ? armoryRuleStack[armoryRuleStack.length - 1]
      : null;
  const handleSelectArmoryTerm = (entry: KtGlossaryEntry) => {
    setArmoryRuleStack((prev) => {
      const top = prev.length > 0 ? prev[prev.length - 1] : null;
      if (top && top.id === entry.id) return [];
      return [...prev, entry];
    });
  };

  // Sub-tab 2: Cosmetics Shop category & live preview state
  const [cosmeticCat, setCosmeticCat] = useState<CosmeticCategory>('team_skin');
  const [skinFactionFilter, setSkinFactionFilter] = useState<FactionId | 'all'>('all');
  const activeRoster = useMemo(
    () => ALL_ROSTERS.find((r) => r.id === selectedRosterId) ?? ALL_ROSTERS[0],
    [selectedRosterId]
  );

  const [previewFactionId, setPreviewFactionId] = useState<FactionId>(
    activeRoster.factionId
  );
  const [previewSkinId, setPreviewSkinId] = useState<string>(
    profile.equippedCosmetics.teamSkinsByFaction[activeRoster.factionId] ??
      DEFAULT_SKIN_ID
  );
  const [previewPedestalId, setPreviewPedestalId] = useState<string>(
    profile.equippedCosmetics.pedestalId
  );
  const [previewVfxId, setPreviewVfxId] = useState<string>(
    profile.equippedCosmetics.vfxId
  );
  const [previewMapThemeId, setPreviewMapThemeId] = useState<string>(
    profile.equippedCosmetics.mapThemeId
  );

  // Sub-tab 3: Default Roster Loadout Preset editor
  const unlockedRosters = useMemo(
    () => ALL_ROSTERS.filter((r) => isRosterUnlocked(profile, r.id)),
    [profile]
  );
  const [presetRosterId, setPresetRosterId] = useState<RosterVariantId>(
    isRosterUnlocked(profile, selectedRosterId)
      ? selectedRosterId
      : unlockedRosters[0]?.id ?? 'sw_wolf_scouts'
  );
  const resolvedPresetRosterId = isRosterUnlocked(profile, presetRosterId)
    ? presetRosterId
    : unlockedRosters[0]?.id ?? 'sw_wolf_scouts';

  const presetBaseRoster = useMemo(
    () =>
      ALL_ROSTERS.find((r) => r.id === resolvedPresetRosterId) ?? ALL_ROSTERS[0],
    [resolvedPresetRosterId]
  );

  const [draftLoadouts, setDraftLoadouts] = useState<
    Partial<Record<RosterVariantId, SquadCustomConfig>>
  >(() => ({ ...profile.savedLoadouts }));

  const currentDraftCustom: SquadCustomConfig = useMemo(() => {
    const existing = draftLoadouts[presetBaseRoster.id];
    if (existing) return existing;
    const saved = profile.savedLoadouts[presetBaseRoster.id];
    if (saved) return saved;
    return getQuickPlayPresetForRoster(presetBaseRoster.id).squadCustom;
  }, [draftLoadouts, presetBaseRoster.id, profile.savedLoadouts]);

  const presetCustomizedRoster = useMemo(
    () => applySquadCustomizationsToRoster(presetBaseRoster, currentDraftCustom),
    [presetBaseRoster, currentDraftCustom]
  );

  const presetSpentPersonalEp = useMemo(
    () => getTotalSpentPersonalEp(presetBaseRoster, currentDraftCustom),
    [presetBaseRoster, currentDraftCustom]
  );

  const showToast = (tone: 'ok' | 'warn', text: string) => {
    setToast({ tone, text });
  };

  // Preview Stage derived visuals
  const previewFactionRoster = useMemo(
    () =>
      ALL_ROSTERS.find((r) => r.factionId === previewFactionId) ?? ALL_ROSTERS[0],
    [previewFactionId]
  );
  const previewOperative = previewFactionRoster.operatives[0];
  const previewSkinObj = getTeamSkinById(previewSkinId);
  const previewPedestalObj = getPedestalStyleById(previewPedestalId);
  const previewVfxObj = getCombatVfxStyleById(previewVfxId);
  const previewMapObj = getMapThemeById(previewMapThemeId);

  const filteredSkins = useMemo(() => {
    if (skinFactionFilter === 'all') return TEAM_SKINS;
    return TEAM_SKINS.filter(
      (s) => s.factionId === 'all' || s.factionId === skinFactionFilter
    );
  }, [skinFactionFilter]);

  const handleUnlockRoster = (rosterId: RosterVariantId, rosterName: string) => {
    const res = purchaseRosterWithGold(profile, rosterId);
    if (!res.ok) {
      sfx.playClick();
      showToast(
        'warn',
        res.error || '军功金币不足，打赢排位、领三胜箱或通关训练营即可获取！'
      );
      return;
    }
    sfx.playStormOrBuff();
    onUpdateProfile(res.profile);
    onSelectActiveRoster(rosterId);
    showToast(
      'ok',
      `🎖️ 成功招募【${rosterName}】（消耗 ${res.pricePaid} 🪙），已设为当前出战小队！`
    );
  };

  const handleCosmeticAction = (
    cat: CosmeticCategory,
    itemId: string,
    itemName: string,
    priceGold: number,
    targetFactionId?: FactionId
  ) => {
    const res = purchaseAndEquipCosmetic(
      profile,
      cat,
      itemId,
      priceGold,
      targetFactionId
    );
    if (!res.ok) {
      sfx.playClick();
      showToast(
        'warn',
        res.error || '军功金币不足，打赢排位或通关训练营即可获取！'
      );
      return;
    }
    sfx.playStormOrBuff();
    if (cat === 'team_skin') {
      if (targetFactionId) setPreviewFactionId(targetFactionId);
      setPreviewSkinId(itemId);
    } else if (cat === 'pedestal') {
      setPreviewPedestalId(itemId);
    } else if (cat === 'combat_vfx') {
      setPreviewVfxId(itemId);
    } else if (cat === 'map_theme') {
      setPreviewMapThemeId(itemId);
    }
    onUpdateProfile(res.profile);
    showToast(
      'ok',
      res.purchased
        ? `✨ 已解锁并穿戴【${itemName}】（-${priceGold} 🪙）！`
        : `✅ 已穿戴外观【${itemName}】！`
    );
  };

  const updateDraftOperative = (
    templateId: string,
    updater: (
      prev: NonNullable<SquadCustomConfig[string]>
    ) => NonNullable<SquadCustomConfig[string]>
  ) => {
    setDraftLoadouts((prevAll) => {
      const curRosterCfg =
        prevAll[presetBaseRoster.id] ?? currentDraftCustom;
      const curOpCfg = curRosterCfg[templateId] ?? {};
      return {
        ...prevAll,
        [presetBaseRoster.id]: {
          ...curRosterCfg,
          [templateId]: updater(curOpCfg),
        },
      };
    });
  };

  const handleSavePreset = () => {
    sfx.playStormOrBuff();
    const updated = saveRosterLoadoutPreset(
      profile,
      presetBaseRoster.id,
      currentDraftCustom
    );
    onUpdateProfile(updated);
    showToast(
      'ok',
      `💾 已保存【${presetBaseRoster.name}】默认军表预设！点击「⚡ 快速开战」将自动套用。`
    );
  };

  return (
    <div className="hub-panel-stack">
      {/* Sub-Navigation & Zero P2W Header */}
      <div className="hub-section-header">
        <div>
          <h2>🛡️ 军械库与涂装商店</h2>
          <p className="hub-section-sub">
            100% 零数值平衡影响（Zero Pay-to-Win）· 解锁全 {ALL_ROSTERS.length} 支官方杀戮小队与{' '}
            {TOTAL_COLLECTIBLE_COSMETICS} 款纯外观涂装/底座/特效/战区主题
          </p>
        </div>

        <div className="hub-subtab-bar" role="tablist" aria-label="军械库分类">
          <button
            id="armory-subtab-recruit"
            type="button"
            role="tab"
            aria-selected={subTab === 'recruit'}
            className={`hub-subtab-btn ${subTab === 'recruit' ? 'active' : ''}`}
            onClick={() => {
              sfx.playClick();
              setArmoryRuleStack([]);
              setSubTab('recruit');
            }}
          >
            🎖️ 小队招募 ({profile.unlockedRosterIds.length}/{ALL_ROSTERS.length})
          </button>
          <button
            id="armory-subtab-cosmetics"
            type="button"
            role="tab"
            aria-selected={subTab === 'cosmetics'}
            className={`hub-subtab-btn ${subTab === 'cosmetics' ? 'active' : ''}`}
            onClick={() => {
              sfx.playClick();
              setArmoryRuleStack([]);
              setSubTab('cosmetics');
            }}
          >
            🎨 涂装与风格工坊 ({profile.ownedCosmeticIds.length}/{TOTAL_COLLECTIBLE_COSMETICS})
          </button>
          <button
            id="armory-subtab-loadouts"
            type="button"
            role="tab"
            aria-selected={subTab === 'loadouts'}
            className={`hub-subtab-btn ${subTab === 'loadouts' ? 'active' : ''}`}
            onClick={() => {
              sfx.playClick();
              setArmoryRuleStack([]);
              setSubTab('loadouts');
            }}
          >
            🔧 默认军表预设
          </button>
        </div>
      </div>

      {toast && (
        <div className={`hub-notice-banner ${toast.tone}`} role="status">
          <span>{toast.text}</span>
          <button
            type="button"
            className="hub-notice-close"
            onClick={() => setToast(null)}
            aria-label="关闭提示"
          >
            ✕
          </button>
        </div>
      )}

      {/* ==================== SUB-TAB 1: ROSTER RECRUITMENT ==================== */}
      {subTab === 'recruit' && (
        <div className="hub-recruit-grid">
          {ROSTER_UNLOCK_CATALOG.map((meta) => {
            const roster = ALL_ROSTERS.find((r) => r.id === meta.rosterId);
            if (!roster) return null;
            const group = FACTION_GROUPS.find((g) => g.id === meta.factionId);
            const unlocked = isRosterUnlocked(profile, meta.rosterId);
            const isSelected = selectedRosterId === meta.rosterId;
            const shortfall = Math.max(0, meta.priceGold - profile.gold);
            const equippedSkin =
              profile.equippedCosmetics.teamSkinsByFaction[meta.factionId] ??
              DEFAULT_SKIN_ID;
            const isPloysOpen = previewPloysRosterId === meta.rosterId;

            return (
              <article
                key={meta.rosterId}
                id={`armory-roster-card-${meta.rosterId}`}
                className={`hub-roster-card ${unlocked ? 'unlocked' : 'locked'} ${
                  isSelected ? 'selected' : ''
                }`}
              >
                <div className="hub-rc-head">
                  <div className="hub-rc-title-wrap">
                    {group && (
                      <img
                        src={getFactionEmblemDataUrl(
                          group.emblemType,
                          group.bannerColor
                        )}
                        alt={group.name}
                        className="kt-chibi-img hub-rc-emblem"
                      />
                    )}
                    <div>
                      <div className="hub-rc-badges">
                        <span className={`hub-tier-pill ${meta.tier}`}>
                          {meta.tierLabel}
                        </span>
                        <span className="hub-count-pill">
                          {roster.operatives.length} 人编制 · {roster.ploys.length} 团策
                        </span>
                      </div>
                      <h3>
                        {roster.badgeIcon} {meta.name}
                      </h3>
                      <div className="hub-rc-en">{meta.nameEn}</div>
                    </div>
                  </div>

                  <div className="hub-rc-price-col">
                    {unlocked ? (
                      <span className="hub-owned-badge">
                        {meta.isStarterFree ? '✅ 免费首发' : '✅ 已招募'}
                      </span>
                    ) : (
                      <span className="hub-price-tag">🪙 {meta.priceGold}</span>
                    )}
                  </div>
                </div>

                <p className="hub-rc-summary">{meta.archetypeSummary}</p>

                {/* Chibi Operative Lineup (Clickable BEFORE unlocking!) */}
                <div className="hub-rc-lineup">
                  {roster.operatives.map((op) => (
                    <button
                      key={op.templateId}
                      type="button"
                      className="hub-mini-op-chip"
                      onClick={() => {
                        sfx.playClick();
                        onInspectOperative(op, roster);
                      }}
                      title={`点击查看 ${op.name} 完整数据卡（无需解锁即可预览）`}
                    >
                      <img
                        src={getOperativeDataUrl(op, false, equippedSkin)}
                        alt={op.shortName}
                        className="kt-chibi-img hub-mini-op-img"
                      />
                      <span>{op.shortName}</span>
                    </button>
                  ))}
                </div>

                {/* Action Row: Preview Datacards & Ploys + Unlock / Select */}
                <div className="hub-rc-actions">
                  <button
                    id={`preview-datacards-${meta.rosterId}`}
                    type="button"
                    className="hub-btn-slate"
                    onClick={() => {
                      sfx.playClick();
                      setArmoryRuleStack([]);
                      setPreviewPloysRosterId(isPloysOpen ? null : meta.rosterId);
                    }}
                  >
                    {isPloysOpen ? '收起数据卡与团策' : '查看完整数据卡与团策'}
                  </button>

                  {unlocked ? (
                    <button
                      id={`equip-roster-${meta.rosterId}`}
                      type="button"
                      className={isSelected ? 'hub-btn-active-tag' : 'hub-btn-brass'}
                      onClick={() => {
                        sfx.playClick();
                        onSelectActiveRoster(meta.rosterId);
                        showToast('ok', `已切换出战小队为【${meta.name}】！`);
                      }}
                    >
                      {isSelected ? '⭐ 当前出战中' : '⚔️ 设为出战小队'}
                    </button>
                  ) : shortfall === 0 ? (
                    <button
                      id={`unlock-roster-${meta.rosterId}`}
                      type="button"
                      className="hub-btn-gold"
                      onClick={() => handleUnlockRoster(meta.rosterId, meta.name)}
                    >
                      🪙 {meta.priceGold} 立即解锁招募
                    </button>
                  ) : (
                    <button
                      id={`unlock-roster-${meta.rosterId}`}
                      type="button"
                      className="hub-btn-shortfall"
                      onClick={() => handleUnlockRoster(meta.rosterId, meta.name)}
                      title={`当前拥有 ${profile.gold} 🪙，需要 ${meta.priceGold} 🪙`}
                    >
                      🔒 还差 {shortfall} 🪙 · 排位/训练营获取
                    </button>
                  )}
                </div>

                {/* Inline Full Datacards, Faction Rules & Ploys Preview (No Unlock Required!) */}
                {isPloysOpen && (
                  <div className="hub-roster-preview-drawer">
                    <div className="hub-rpd-head">
                      <strong>
                        {stripLeadingEmojiNoise(roster.factionRuleTitle)}（先看图鉴再解锁）
                      </strong>
                      <button
                        type="button"
                        className="hub-btn-subtle"
                        onClick={() => {
                          sfx.playClick();
                          onOpenRosterInLibrary(roster.id);
                        }}
                      >
                        查看完整数据卡与计谋 ▸
                      </button>
                    </div>
                    <p className="hub-rpd-rule">
                      <KtTermText
                        text={stripLeadingEmojiNoise(roster.factionRuleDesc)}
                        onSelectTerm={handleSelectArmoryTerm}
                        activeEntryId={activeArmoryRule?.id ?? null}
                      />
                    </p>

                    {activeArmoryRule && (
                      <KtRuleFocusCard
                        entry={activeArmoryRule}
                        canGoBack={armoryRuleStack.length > 1}
                        onBack={() =>
                          setArmoryRuleStack((prev) =>
                            prev.length > 1 ? prev.slice(0, -1) : []
                          )
                        }
                        onClose={() => setArmoryRuleStack([])}
                        onSelectTerm={handleSelectArmoryTerm}
                      />
                    )}

                    {roster.subOptions && roster.subOptions.length > 0 && (
                      <div className="hub-rpd-subopts">
                        <strong>
                          {stripLeadingEmojiNoise(roster.subOptionsTitle || '阵营教条')}：
                        </strong>
                        <div className="hub-rpd-tags">
                          {roster.subOptions.map((opt) => (
                            <span key={opt.id} className="hub-rpd-tag" title={opt.description}>
                              {stripLeadingEmojiNoise(opt.name)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="hub-rpd-ploys-grid">
                      {roster.ploys.map((p) => (
                        <div key={p.id} className={`hub-rpd-ploy ${p.type}`}>
                          <div className="hub-rpd-ploy-top">
                            <strong>{stripLeadingEmojiNoise(p.name)}</strong>
                            <span>
                              {p.type === 'strategy' ? '战略' : '交火'} · {p.cpCost}CP
                            </span>
                          </div>
                          <p>
                            <KtTermText
                              text={stripLeadingEmojiNoise(p.description)}
                              onSelectTerm={handleSelectArmoryTerm}
                              activeEntryId={activeArmoryRule?.id ?? null}
                            />
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="hub-rpd-ops-hint">
                      点击上方任意特工头像即可查看<strong>完整的特工武器与技能数据卡</strong>。
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* ==================== SUB-TAB 2: COSMETICS & STYLE WORKSHOP ==================== */}
      {subTab === 'cosmetics' && (() => {
        const isPreviewSkinEquipped =
          (profile.equippedCosmetics.teamSkinsByFaction[previewFactionId] ??
            DEFAULT_SKIN_ID) === previewSkinObj.id;
        const isPreviewPedestalEquipped =
          profile.equippedCosmetics.pedestalId === previewPedestalObj.id;
        const isPreviewVfxEquipped =
          profile.equippedCosmetics.vfxId === previewVfxObj.id;
        const FACTION_TRYON_LABELS: Record<FactionId, string> = {
          space_wolves: '太空野狼',
          angels_of_death: '死亡天使',
          legion_of_the_damned: '咒缚军团',
          plague_marines: '死亡守卫',
          kommandos: '兽人特战兵',
          nobz_mob: '兽人老大队',
          hunter_clade: '机械神教',
          pathfinders: '钛帝国·探路者',
        };
        return (
        <div className="hub-cosmetics-layout">
          {/* Live Interactive Chibi + Pedestal + Map-Theme + Dice Preview Stage */}
          <section
            className="hub-preview-stage"
            style={{ background: previewMapObj.previewGradient }}
          >
            <div className="hub-stage-top">
              <span className="hub-stage-badge">
                🗺️ 地图主题：{previewMapObj.name}
              </span>
              <span className="hub-stage-p2w-pill">
                ⚖️ 纯外观无数值 · 底座中心透光率 {Math.round(previewPedestalObj.centerAlpha * 100)}%
              </span>
            </div>

            <div className="hub-stage-center">
              <div className="hub-stage-miniature">
                <img
                  src={getOperativeDataUrl(previewOperative, false, previewSkinObj.id)}
                  alt={previewOperative.name}
                  className="kt-chibi-img hub-stage-chibi"
                />
                <div
                  className={`hub-stage-pedestal pattern-${previewPedestalObj.pattern}`}
                  style={{
                    borderColor: previewPedestalObj.rimPrimaryHex,
                    boxShadow: `0 0 14px ${previewPedestalObj.rimPrimaryHex}66, inset 0 0 0 2px ${previewPedestalObj.rimAccentHex}88`,
                    backgroundColor: `rgba(20, 28, 38, ${previewPedestalObj.centerAlpha})`,
                  }}
                >
                  <span
                    className="hub-pedestal-crosshair"
                    style={{ color: previewPedestalObj.rimAccentHex }}
                  >
                    +
                  </span>
                </div>
              </div>

              <div className="hub-stage-dice-box">
                <PixelD6Cube
                  value={6}
                  variant="crit"
                  diceSkinId={previewVfxObj.id}
                  label={previewVfxObj.dicePreviewLabel}
                />
                <div className="hub-stage-vfx-swatches">
                  <span
                    className="hub-swatch-dot"
                    style={{ background: previewVfxObj.particlePrimaryHex }}
                    title="主粒子色"
                  />
                  <span
                    className="hub-swatch-dot"
                    style={{ background: previewVfxObj.particleSecondaryHex }}
                    title="高光粒子色"
                  />
                  <span
                    className="hub-swatch-dot"
                    style={{ background: previewVfxObj.particleEndHex }}
                    title="尾迹余烬色"
                  />
                </div>
              </div>
            </div>

            <div className="hub-stage-bottom">
              <div className="hub-stage-meta">
                <span>
                  🎨 {isPreviewSkinEquipped ? '当前已穿戴' : '当前预览'}：
                  <strong>{previewSkinObj.name}</strong>
                </span>
                <span>
                  💎 {isPreviewPedestalEquipped ? '已装备底座' : '预览底座'}：
                  <strong>{previewPedestalObj.name}</strong>
                </span>
                <span>
                  ✨ {isPreviewVfxEquipped ? '已装备特效' : '预览特效'}：
                  <strong>{previewVfxObj.name}</strong>
                </span>
              </div>

              <div className="hub-stage-faction-switcher">
                <small>试穿阵营：</small>
                {FACTION_GROUPS.map((fg) => (
                  <button
                    key={fg.id}
                    type="button"
                    className={`hub-tiny-pill ${
                      previewFactionId === fg.id ? 'active' : ''
                    }`}
                    onClick={() => {
                      sfx.playClick();
                      setPreviewFactionId(fg.id);
                      const eqSkin =
                        profile.equippedCosmetics.teamSkinsByFaction[fg.id] ??
                        DEFAULT_SKIN_ID;
                      setPreviewSkinId(eqSkin);
                    }}
                  >
                    {fg.rosters[0]?.badgeIcon} {FACTION_TRYON_LABELS[fg.id] ?? fg.name}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 4 Category Pills */}
          <div className="hub-cosmetic-cat-bar">
            {(
              [
                ['team_skin', `🎨 小队涂装 (${TEAM_SKINS.length})`],
                ['pedestal', `💎 微缩底座 (${PEDESTAL_STYLES.length})`],
                ['combat_vfx', `✨ 战斗特效与骰子 (${COMBAT_VFX_STYLES.length})`],
                ['map_theme', `🗺️ 战区地图主题 (${MAP_THEMES.length})`],
              ] as const
            ).map(([catId, label]) => (
              <button
                key={catId}
                id={`cosmetic-cat-${catId}`}
                type="button"
                className={`hub-cat-pill ${cosmeticCat === catId ? 'active' : ''}`}
                onClick={() => {
                  sfx.playClick();
                  setCosmeticCat(catId);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Category 1: Team Skins (17) */}
          {cosmeticCat === 'team_skin' && (
            <>
              <div className="hub-skin-filter-row">
                <button
                  type="button"
                  className={`hub-tiny-pill ${skinFactionFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setSkinFactionFilter('all')}
                >
                  全部阵营 ({TEAM_SKINS.length})
                </button>
                {FACTION_GROUPS.map((fg) => (
                  <button
                    key={fg.id}
                    type="button"
                    className={`hub-tiny-pill ${
                      skinFactionFilter === fg.id ? 'active' : ''
                    }`}
                    onClick={() => {
                      setSkinFactionFilter(fg.id);
                      setPreviewFactionId(fg.id);
                    }}
                  >
                    {fg.rosters[0]?.badgeIcon} {fg.name}
                  </button>
                ))}
              </div>

              <div className="hub-cosmetic-grid">
                {filteredSkins.map((skin) => {
                  const targetFaction: FactionId =
                    skin.factionId === 'all' ? previewFactionId : skin.factionId;
                  const targetRoster =
                    ALL_ROSTERS.find((r) => r.factionId === targetFaction) ??
                    ALL_ROSTERS[0];
                  const owned =
                    DEFAULT_OWNED_COSMETIC_IDS.includes(skin.id) ||
                    profile.ownedCosmeticIds.includes(skin.id);
                  const equipped =
                    (profile.equippedCosmetics.teamSkinsByFaction[targetFaction] ??
                      DEFAULT_SKIN_ID) === skin.id;
                  const shortfall = Math.max(0, skin.priceGold - profile.gold);

                  return (
                    <div
                      key={skin.id}
                      id={`cosmetic-item-${skin.id}`}
                      className={`hub-cosmetic-card ${
                        previewSkinId === skin.id ? 'previewing' : ''
                      } ${equipped ? 'equipped' : ''}`}
                      onClick={() => {
                        setPreviewFactionId(targetFaction);
                        setPreviewSkinId(skin.id);
                      }}
                    >
                      <div className="hub-cc-top">
                        <span
                          className="hub-color-chip"
                          style={{
                            background: skin.tintHex,
                            borderColor: skin.badgeAccent,
                          }}
                        />
                        <span className="hub-cc-tag">
                          {skin.factionId === 'all'
                            ? '全阵营通用'
                            : targetRoster.name.split(' · ')[0]}
                        </span>
                        <span className="hub-cc-price">
                          {owned ? '已拥有' : `🪙 ${skin.priceGold}`}
                        </span>
                      </div>

                      <div className="hub-cc-preview-row">
                        <img
                          src={getOperativeDataUrl(
                            targetRoster.operatives[0],
                            false,
                            skin.id
                          )}
                          alt={skin.name}
                          className="kt-chibi-img hub-cc-thumb"
                        />
                        <div>
                          <h4>{skin.name}</h4>
                          <p>{skin.description}</p>
                        </div>
                      </div>

                      <div className="hub-cc-footer">
                        {owned ? (
                          <button
                            type="button"
                            className={equipped ? 'hub-btn-active-tag' : 'hub-btn-brass'}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCosmeticAction(
                                'team_skin',
                                skin.id,
                                skin.name,
                                skin.priceGold,
                                targetFaction
                              );
                            }}
                          >
                            {equipped ? '✅ 已穿戴' : '穿戴此涂装'}
                          </button>
                        ) : shortfall === 0 ? (
                          <button
                            type="button"
                            className="hub-btn-gold"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCosmeticAction(
                                'team_skin',
                                skin.id,
                                skin.name,
                                skin.priceGold,
                                targetFaction
                              );
                            }}
                          >
                            🪙 {skin.priceGold} 解锁并穿戴
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="hub-btn-shortfall"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCosmeticAction(
                                'team_skin',
                                skin.id,
                                skin.name,
                                skin.priceGold,
                                targetFaction
                              );
                            }}
                          >
                            🔒 还差 {shortfall} 🪙 · 排位/训练营获取
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* Category 2: Miniature Glass Pedestals (6) */}
          {cosmeticCat === 'pedestal' && (
            <div className="hub-cosmetic-grid">
              {PEDESTAL_STYLES.map((ped) => {
                const owned =
                  DEFAULT_OWNED_COSMETIC_IDS.includes(ped.id) ||
                  profile.ownedCosmeticIds.includes(ped.id);
                const equipped = profile.equippedCosmetics.pedestalId === ped.id;
                const shortfall = Math.max(0, ped.priceGold - profile.gold);

                return (
                  <div
                    key={ped.id}
                    id={`cosmetic-item-${ped.id}`}
                    className={`hub-cosmetic-card ${
                      previewPedestalId === ped.id ? 'previewing' : ''
                    } ${equipped ? 'equipped' : ''}`}
                    onClick={() => setPreviewPedestalId(ped.id)}
                  >
                    <div className="hub-cc-top">
                      <span
                        className="hub-color-chip"
                        style={{
                          background: ped.rimPrimaryHex,
                          borderColor: ped.rimAccentHex,
                        }}
                      />
                      <span className="hub-cc-tag">
                        透光率 {Math.round(ped.centerAlpha * 100)}%
                      </span>
                      <span className="hub-cc-price">
                        {owned ? '已拥有' : `🪙 ${ped.priceGold}`}
                      </span>
                    </div>

                    <h4>{ped.name}</h4>
                    <p>{ped.description}</p>
                    {ped.unlockHint && (
                      <div className="hub-cc-hint">🎁 {ped.unlockHint}</div>
                    )}

                    <div className="hub-cc-footer">
                      {owned ? (
                        <button
                          type="button"
                          className={equipped ? 'hub-btn-active-tag' : 'hub-btn-brass'}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCosmeticAction(
                              'pedestal',
                              ped.id,
                              ped.name,
                              ped.priceGold
                            );
                          }}
                        >
                          {equipped ? '✅ 已装备' : '装备此底座'}
                        </button>
                      ) : shortfall === 0 ? (
                        <button
                          type="button"
                          className="hub-btn-gold"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCosmeticAction(
                              'pedestal',
                              ped.id,
                              ped.name,
                              ped.priceGold
                            );
                          }}
                        >
                          🪙 {ped.priceGold} 解锁并装备
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="hub-btn-shortfall"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCosmeticAction(
                              'pedestal',
                              ped.id,
                              ped.name,
                              ped.priceGold
                            );
                          }}
                        >
                          🔒 还差 {shortfall} 🪙 · 排位/训练营获取
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Category 3: Combat VFX & Dice Packs (5) */}
          {cosmeticCat === 'combat_vfx' && (
            <div className="hub-cosmetic-grid">
              {COMBAT_VFX_STYLES.map((vfx) => {
                const owned =
                  DEFAULT_OWNED_COSMETIC_IDS.includes(vfx.id) ||
                  profile.ownedCosmeticIds.includes(vfx.id);
                const equipped = profile.equippedCosmetics.vfxId === vfx.id;
                const shortfall = Math.max(0, vfx.priceGold - profile.gold);

                return (
                  <div
                    key={vfx.id}
                    id={`cosmetic-item-${vfx.id}`}
                    className={`hub-cosmetic-card ${
                      previewVfxId === vfx.id ? 'previewing' : ''
                    } ${equipped ? 'equipped' : ''}`}
                    onClick={() => setPreviewVfxId(vfx.id)}
                  >
                    <div className="hub-cc-top">
                      <span
                        className="hub-color-chip"
                        style={{
                          background: vfx.particlePrimaryHex,
                          borderColor: vfx.particleSecondaryHex,
                        }}
                      />
                      <span className="hub-cc-tag">{vfx.dicePreviewLabel}</span>
                      <span className="hub-cc-price">
                        {owned ? '已拥有' : `🪙 ${vfx.priceGold}`}
                      </span>
                    </div>

                    <h4>{vfx.name}</h4>
                    <p>{vfx.description}</p>

                    <div className="hub-cc-footer">
                      {owned ? (
                        <button
                          type="button"
                          className={equipped ? 'hub-btn-active-tag' : 'hub-btn-brass'}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCosmeticAction(
                              'combat_vfx',
                              vfx.id,
                              vfx.name,
                              vfx.priceGold
                            );
                          }}
                        >
                          {equipped ? '✅ 已装备' : '装备此特效与骰子'}
                        </button>
                      ) : shortfall === 0 ? (
                        <button
                          type="button"
                          className="hub-btn-gold"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCosmeticAction(
                              'combat_vfx',
                              vfx.id,
                              vfx.name,
                              vfx.priceGold
                            );
                          }}
                        >
                          🪙 {vfx.priceGold} 解锁并装备
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="hub-btn-shortfall"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCosmeticAction(
                              'combat_vfx',
                              vfx.id,
                              vfx.name,
                              vfx.priceGold
                            );
                          }}
                        >
                          🔒 还差 {shortfall} 🪙 · 排位/训练营获取
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Category 4: Killzone Map Themes (4) */}
          {cosmeticCat === 'map_theme' && (
            <div className="hub-cosmetic-grid">
              {MAP_THEMES.map((theme) => {
                const owned =
                  DEFAULT_OWNED_COSMETIC_IDS.includes(theme.id) ||
                  profile.ownedCosmeticIds.includes(theme.id);
                const equipped = profile.equippedCosmetics.mapThemeId === theme.id;
                const shortfall = Math.max(0, theme.priceGold - profile.gold);

                return (
                  <div
                    key={theme.id}
                    id={`cosmetic-item-${theme.id}`}
                    className={`hub-cosmetic-card ${
                      previewMapThemeId === theme.id ? 'previewing' : ''
                    } ${equipped ? 'equipped' : ''}`}
                    onClick={() => setPreviewMapThemeId(theme.id)}
                  >
                    <div
                      className="hub-map-swatch-banner"
                      style={{ background: theme.previewGradient }}
                    >
                      <span>{theme.nameEn}</span>
                      <span>{owned ? '已拥有' : `🪙 ${theme.priceGold}`}</span>
                    </div>

                    <h4>{theme.name}</h4>
                    <p>{theme.description}</p>

                    <div className="hub-cc-footer">
                      {owned ? (
                        <button
                          type="button"
                          className={equipped ? 'hub-btn-active-tag' : 'hub-btn-brass'}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCosmeticAction(
                              'map_theme',
                              theme.id,
                              theme.name,
                              theme.priceGold
                            );
                          }}
                        >
                          {equipped ? '✅ 已装备' : '装备此地图主题'}
                        </button>
                      ) : shortfall === 0 ? (
                        <button
                          type="button"
                          className="hub-btn-gold"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCosmeticAction(
                              'map_theme',
                              theme.id,
                              theme.name,
                              theme.priceGold
                            );
                          }}
                        >
                          🪙 {theme.priceGold} 解锁并装备
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="hub-btn-shortfall"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCosmeticAction(
                              'map_theme',
                              theme.id,
                              theme.name,
                              theme.priceGold
                            );
                          }}
                        >
                          🔒 还差 {shortfall} 🪙 · 排位/训练营获取
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        );
      })()}

      {/* ==================== SUB-TAB 3: DEFAULT LOADOUT PRESETS ==================== */}
      {subTab === 'loadouts' && (
        <div className="hub-loadouts-panel">
          <div className="hub-loadout-selector-row">
            <span>选择已解锁小队配置「⚡ 快速开战」默认军表：</span>
            <div className="hub-unlocked-pills">
              {unlockedRosters.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`hub-tiny-pill ${
                    presetBaseRoster.id === r.id ? 'active' : ''
                  }`}
                  onClick={() => {
                    sfx.playClick();
                    setPresetRosterId(r.id);
                  }}
                >
                  {r.badgeIcon} {r.name}
                  {profile.savedLoadouts[r.id] ? ' 💾' : ''}
                </button>
              ))}
            </div>
          </div>

          <div className="hub-loadout-toolbar">
            <div>
              <strong>
                {presetBaseRoster.badgeIcon} {presetBaseRoster.name}
              </strong>
              <span className="hub-ep-badge">
                专属军备已占 {presetSpentPersonalEp} / {MAX_PERSONAL_EP} EP
              </span>
            </div>
            <div className="hub-loadout-tool-btns">
              <button
                type="button"
                className="hub-btn-subtle"
                onClick={() => {
                  sfx.playClick();
                  onOpenRosterInLibrary(presetBaseRoster.id);
                }}
              >
                查看完整数据卡与计谋 ▸
              </button>
              <button
                type="button"
                className="hub-btn-subtle"
                onClick={() => {
                  sfx.playClick();
                  setDraftLoadouts((prev) => ({
                    ...prev,
                    [presetBaseRoster.id]: getQuickPlayPresetForRoster(
                      presetBaseRoster.id
                    ).squadCustom,
                  }));
                }}
              >
                ⚡ 恢复官方推荐
              </button>
              <button
                type="button"
                className="hub-btn-subtle"
                onClick={() => {
                  sfx.playClick();
                  setDraftLoadouts((prev) => ({
                    ...prev,
                    [presetBaseRoster.id]: {},
                  }));
                }}
              >
                ↺ 清空单兵预设
              </button>
              <button
                id="save-default-loadout-preset-btn"
                type="button"
                className="hub-btn-gold"
                onClick={handleSavePreset}
              >
                💾 保存为快速开战默认军表
              </button>
            </div>
          </div>

          {activeArmoryRule && (
            <KtRuleFocusCard
              entry={activeArmoryRule}
              canGoBack={armoryRuleStack.length > 1}
              onBack={() =>
                setArmoryRuleStack((prev) =>
                  prev.length > 1 ? prev.slice(0, -1) : []
                )
              }
              onClose={() => setArmoryRuleStack([])}
              onSelectTerm={handleSelectArmoryTerm}
            />
          )}

          <div className="hub-preset-ops-grid">
            {presetBaseRoster.operatives.map((origOp, idx) => {
              const custOp = presetCustomizedRoster.operatives[idx] || origOp;
              const opCfg = currentDraftCustom[origOp.templateId] ?? {};
              const selectedWepOpt = opCfg.weaponOptionId ?? 'default';
              const equippedIds = opCfg.personalGearIds ?? [];
              const initOrder: OrderState = opCfg.initialOrder ?? 'conceal';
              const weaponOptions = getOperativeWeaponOptions(origOp);
              const availableGear = getAvailablePersonalWargearForOperative(
                presetBaseRoster.factionId,
                origOp,
                custOp.weapons
              );
              const equippedSkin =
                profile.equippedCosmetics.teamSkinsByFaction[
                  presetBaseRoster.factionId
                ] ?? DEFAULT_SKIN_ID;

              return (
                <div key={origOp.templateId} className="hub-preset-op-card">
                  <div className="hub-preset-op-head">
                    <button
                      type="button"
                      className="hub-preset-op-id"
                      onClick={() => onInspectOperative(custOp, presetCustomizedRoster)}
                    >
                      <img
                        src={getOperativeDataUrl(custOp, false, equippedSkin)}
                        alt={custOp.shortName}
                        className="kt-chibi-img hub-preset-avatar"
                      />
                      <div>
                        <strong>{stripLeadingEmojiNoise(custOp.name)}</strong>
                        <small>
                          耐伤 {custOp.wounds} · 移动 {custOp.move}&quot; · 豁免 {custOp.save}+ · APL {custOp.apl}
                        </small>
                      </div>
                    </button>

                    <div className="order-mini-toggle-group">
                      <button
                        type="button"
                        className={`order-mini-toggle conceal ${
                          initOrder === 'conceal' ? 'active' : ''
                        }`}
                        onClick={() => {
                          sfx.playClick();
                          updateDraftOperative(origOp.templateId, (prev) => ({
                            ...prev,
                            initialOrder: 'conceal',
                          }));
                        }}
                      >
                        ▼ 隐蔽
                      </button>
                      <button
                        type="button"
                        className={`order-mini-toggle engage ${
                          initOrder === 'engage' ? 'active' : ''
                        }`}
                        onClick={() => {
                          sfx.playClick();
                          updateDraftOperative(origOp.templateId, (prev) => ({
                            ...prev,
                            initialOrder: 'engage',
                          }));
                        }}
                      >
                        ▲ 交战
                      </button>
                    </div>
                  </div>

                  {/* Clean Zero-Icon Equipped Weapon Summary + Clickable Weapon Rules */}
                  {custOp.weapons.length > 0 && (
                    <div className="hub-preset-row">
                      {custOp.weapons.map((w) => {
                        const ruleEntries = buildWeaponRuleEntries(w);
                        return (
                          <div
                            key={w.id}
                            style={{
                              fontSize: '11.5px',
                              lineHeight: 1.45,
                              color: 'var(--ktcn-ink, inherit)',
                            }}
                          >
                            <strong>{stripLeadingEmojiNoise(w.name)}</strong>{' '}
                            <span style={{ opacity: 0.78 }}>
                              ({w.attacks}A · {w.hit}+ · {w.dmgNormal}/{w.dmgCrit})
                            </span>
                            {ruleEntries.length > 0 && (
                              <span style={{ marginLeft: '6px' }}>
                                {ruleEntries.map((entry, rIdx) => (
                                  <React.Fragment key={`${w.id}-r-${entry.id}-${rIdx}`}>
                                    {rIdx > 0 && <span className="ktcn-rule-sep">，</span>}
                                    <button
                                      type="button"
                                      className={`kt-term-link${
                                        activeArmoryRule?.id === entry.id ? ' is-active' : ''
                                      }`}
                                      data-glossary-id={entry.id}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleSelectArmoryTerm(entry);
                                      }}
                                    >
                                      {entry.titleZh}
                                    </button>
                                  </React.Fragment>
                                ))}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {weaponOptions.length > 1 && (
                    <div className="hub-preset-row">
                      <small>武备切换：</small>
                      <div className="hub-preset-pills">
                        {weaponOptions.map((wOpt) => (
                          <button
                            key={wOpt.id}
                            type="button"
                            className={`hub-tiny-pill ${
                              selectedWepOpt === wOpt.id ? 'active' : ''
                            }`}
                            onClick={() => {
                              sfx.playClick();
                              const hasRanged = wOpt.weapons.some(
                                (w) => w.type === 'ranged'
                              );
                              updateDraftOperative(origOp.templateId, (prev) => ({
                                ...prev,
                                weaponOptionId: wOpt.id,
                                personalGearIds: (prev.personalGearIds ?? []).filter(
                                  (gid) => {
                                    const g = getPersonalWargearById(gid);
                                    return !(g?.requiresRanged && !hasRanged);
                                  }
                                ),
                              }));
                            }}
                          >
                            {stripLeadingEmojiNoise(wOpt.label)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {availableGear.length > 0 && (
                    <div className="hub-preset-row">
                      <small>专属装备：</small>
                      <div className="hub-preset-pills">
                        {availableGear.map((gItem) => {
                          const isOn = equippedIds.includes(gItem.id);
                          const cantAfford =
                            !isOn &&
                            (presetSpentPersonalEp + gItem.epCost >
                              MAX_PERSONAL_EP ||
                              equippedIds.length >= 2);
                          return (
                            <button
                              key={gItem.id}
                              type="button"
                              disabled={cantAfford}
                              className={`hub-tiny-pill ${isOn ? 'active' : ''}`}
                              onClick={() => {
                                sfx.playClick();
                                updateDraftOperative(origOp.templateId, (prev) => {
                                  const list = prev.personalGearIds ?? [];
                                  return {
                                    ...prev,
                                    personalGearIds: isOn
                                      ? list.filter((x) => x !== gItem.id)
                                      : [...list, gItem.id],
                                  };
                                });
                              }}
                              title={
                                cantAfford
                                  ? `超出 ${MAX_PERSONAL_EP} EP 预算或单兵上限 (2件)`
                                  : stripLeadingEmojiNoise(gItem.detailDesc)
                              }
                            >
                              {isOn ? '已配 · ' : ''}
                              {stripLeadingEmojiNoise(gItem.name)} ({gItem.epCost}EP)
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
