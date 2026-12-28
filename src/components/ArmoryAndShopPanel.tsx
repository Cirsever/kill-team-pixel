import React, { useMemo, useState } from 'react';
import type {
  EquipmentId,
  FactionId,
  OperativeTemplate,
  OrderState,
  RosterDefinition,
  RosterVariantId,
  SquadCustomConfig,
} from '../types/game';
import { ALL_ROSTERS, FACTION_GROUPS } from '../data/factions';
import { EQUIPMENT_CARDS, getEquipmentRichMeta } from '../data/equipment';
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
  stripLeadingEmojiNoise,
} from '../data/ktGlossary';
import {
  KtOperativeCard,
  KtRuleFocusCard,
  KtTermText,
} from './KtDatacardSystem';
import './kt-datacard.css';
import { PixelD6Cube } from './PixelDiceRoller';
import { sfx } from '../engine/sfx';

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
  sharedEquipment?: EquipmentId[];
  onSharedEquipmentChange?: (next: EquipmentId[]) => void;
  squadCustomByRoster?: Record<string, SquadCustomConfig>;
  onSquadCustomChange?: (
    rosterId: RosterVariantId,
    nextConfig: SquadCustomConfig
  ) => void;
}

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

function mapCosmeticCategoryToEquipCategory(
  category: CosmeticCategory
): CosmeticEquipCategory {
  return category === 'combat_vfx' ? 'vfx' : category;
}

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
  sharedEquipment,
  onSharedEquipmentChange,
  squadCustomByRoster,
  onSquadCustomChange,
}) => {
  const [subTab, setSubTab] = useState<'recruit' | 'cosmetics'>(
    initialSubTab === 'cosmetics' ? 'cosmetics' : 'recruit'
  );
  const [toast, setToast] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(
    null
  );

  // Split-workspace inspected roster & inner mode
  const [inspectedRosterId, setInspectedRosterId] =
    useState<RosterVariantId>(selectedRosterId);
  const [workspaceMode, setWorkspaceMode] = useState<'loadout' | 'datacards'>(
    'loadout'
  );
  const [expandedOpIds, setExpandedOpIds] = useState<Record<string, boolean>>({});
  const [armoryRuleStack, setArmoryRuleStack] = useState<KtGlossaryEntry[]>([]);

  // Local fallback state when rendered standalone (e.g. unit tests)
  const [localSharedEquipment, setLocalSharedEquipment] = useState<EquipmentId[]>([
    'eq_smoke_grenade',
    'eq_purity_talisman',
  ]);
  const activeSharedEquipment = sharedEquipment ?? localSharedEquipment;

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

  // Cosmetics shop state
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

  // Inspected Roster Derived Data
  const inspectedMeta = useMemo(
    () =>
      ROSTER_UNLOCK_CATALOG.find((m) => m.rosterId === inspectedRosterId) ??
      ROSTER_UNLOCK_CATALOG[0],
    [inspectedRosterId]
  );
  const inspectedBaseRoster = useMemo(
    () =>
      ALL_ROSTERS.find((r) => r.id === inspectedMeta.rosterId) ?? ALL_ROSTERS[0],
    [inspectedMeta.rosterId]
  );
  const inspectedGroup = useMemo(
    () =>
      FACTION_GROUPS.find((g) => g.id === inspectedBaseRoster.factionId) ??
      FACTION_GROUPS[0],
    [inspectedBaseRoster.factionId]
  );
  const inspectedUnlocked = isRosterUnlocked(profile, inspectedBaseRoster.id);
  const inspectedIsSelected = selectedRosterId === inspectedBaseRoster.id;
  const inspectedShortfall = Math.max(0, inspectedMeta.priceGold - profile.gold);
  const inspectedSkinId =
    profile.equippedCosmetics.teamSkinsByFaction[inspectedBaseRoster.factionId] ??
    DEFAULT_SKIN_ID;

  const currentSquadCustom: SquadCustomConfig = useMemo(() => {
    const fromParent = squadCustomByRoster?.[inspectedBaseRoster.id];
    if (fromParent) return fromParent;
    const fromProfile = profile.savedLoadouts[inspectedBaseRoster.id];
    if (fromProfile) return fromProfile;
    return getQuickPlayPresetForRoster(inspectedBaseRoster.id).squadCustom;
  }, [squadCustomByRoster, profile.savedLoadouts, inspectedBaseRoster.id]);

  const inspectedCustomRoster = useMemo(
    () => applySquadCustomizationsToRoster(inspectedBaseRoster, currentSquadCustom),
    [inspectedBaseRoster, currentSquadCustom]
  );

  const spentPersonalEp = useMemo(
    () => getTotalSpentPersonalEp(inspectedBaseRoster, currentSquadCustom),
    [inspectedBaseRoster, currentSquadCustom]
  );
  const totalSquadEp = spentPersonalEp + activeSharedEquipment.length;

  const showToast = (tone: 'ok' | 'warn', text: string) => {
    setToast({ tone, text });
  };

  // Auto-save loadout mutations immediately to profile.savedLoadouts + SetupScreen state
  const commitSquadCustom = (nextCfg: SquadCustomConfig) => {
    onSquadCustomChange?.(inspectedBaseRoster.id, nextCfg);
    if (inspectedUnlocked) {
      const updated = saveRosterLoadoutPreset(
        profile,
        inspectedBaseRoster.id,
        nextCfg
      );
      onUpdateProfile(updated);
    }
  };

  const updateOperativeCustom = (
    templateId: string,
    updater: (
      prev: NonNullable<SquadCustomConfig[string]>
    ) => NonNullable<SquadCustomConfig[string]>
  ) => {
    const curOpCfg = currentSquadCustom[templateId] ?? {};
    const nextCfg: SquadCustomConfig = {
      ...currentSquadCustom,
      [templateId]: updater(curOpCfg),
    };
    commitSquadCustom(nextCfg);
  };

  const handleToggleSharedEquipment = (id: EquipmentId) => {
    const exists = activeSharedEquipment.includes(id);
    if (exists) {
      sfx.playClick();
      const next = activeSharedEquipment.filter((x) => x !== id);
      if (onSharedEquipmentChange) {
        onSharedEquipmentChange(next);
      } else {
        setLocalSharedEquipment(next);
      }
      return;
    }
    if (spentPersonalEp + activeSharedEquipment.length + 1 > MAX_PERSONAL_EP) {
      sfx.playClick();
      showToast('warn', `小队军备已达 ${MAX_PERSONAL_EP} EP 上限，请先卸下其他军备。`);
      return;
    }
    sfx.playClick();
    const next = [...activeSharedEquipment, id];
    if (onSharedEquipmentChange) {
      onSharedEquipmentChange(next);
    } else {
      setLocalSharedEquipment(next);
    }
  };

  const handleApplyRecommendedLoadout = () => {
    sfx.playStormOrBuff();
    const preset = getQuickPlayPresetForRoster(inspectedBaseRoster.id);
    commitSquadCustom(preset.squadCustom);
    const nextEq = preset.equipment.slice(0, MAX_PERSONAL_EP);
    if (onSharedEquipmentChange) {
      onSharedEquipmentChange(nextEq);
    } else {
      setLocalSharedEquipment(nextEq);
    }
    showToast(
      'ok',
      `已套用【${stripLeadingEmojiNoise(inspectedBaseRoster.name)}】推荐 4 EP 军表并自动保存。`
    );
  };

  const handleClearLoadout = () => {
    sfx.playClick();
    commitSquadCustom({});
    if (onSharedEquipmentChange) {
      onSharedEquipmentChange([]);
    } else {
      setLocalSharedEquipment([]);
    }
    showToast('ok', '已清空当前小队 4 EP 军备配置。');
  };

  const handleUnlockRoster = (rosterId: RosterVariantId, rosterName: string) => {
    const res = purchaseRosterWithGold(profile, rosterId);
    if (!res.ok) {
      sfx.playClick();
      showToast(
        'warn',
        res.error || '军功金币不足，完成排位对弈或新兵试炼即可获取金币。'
      );
      return;
    }
    sfx.playStormOrBuff();
    onUpdateProfile(res.profile);
    onSelectActiveRoster(rosterId);
    setInspectedRosterId(rosterId);
    setWorkspaceMode('loadout');
    showToast(
      'ok',
      `成功招募【${stripLeadingEmojiNoise(rosterName)}】（消耗 ${res.pricePaid} 金币），已设为当前出战小队。`
    );
  };

  // Cosmetics preview derived visuals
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
        res.error || '军功金币不足，完成对弈或试炼即可获取金币。'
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
        ? `已解锁并装备【${itemName}】（-${priceGold} 金币）。`
        : `已切换外观【${itemName}】。`
    );
  };

  const handleSelectRosterForInspection = (
    rosterId: RosterVariantId,
    targetMode?: 'loadout' | 'datacards'
  ) => {
    sfx.playClick();
    setInspectedRosterId(rosterId);
    setArmoryRuleStack([]);
    setExpandedOpIds({});
    if (targetMode) {
      setWorkspaceMode(targetMode);
    } else {
      setWorkspaceMode(isRosterUnlocked(profile, rosterId) ? 'loadout' : 'datacards');
    }
  };

  return (
    <div className="hub-panel-stack">
      {/* Sub-Navigation Header */}
      <div className="hub-section-header">
        <div>
          <span className="hub-terminal-kicker">SQUAD DECK &amp; ARMORY</span>
          <h2>小队编制与战术军械库</h2>
          <p className="hub-section-sub">
            零数值影响（Zero Pay-to-Win）· 全 {ALL_ROSTERS.length} 支官方杀戮小队固定军表配装、招募与{' '}
            {TOTAL_COLLECTIBLE_COSMETICS} 款外观涂装
          </p>
        </div>

        <div className="hub-subtab-bar" role="tablist" aria-label="小队与外观分类">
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
            小队招募与配装 ({profile.unlockedRosterIds.length}/{ALL_ROSTERS.length})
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
            棋盘与棋子外观 ({profile.ownedCosmeticIds.length}/{TOTAL_COLLECTIBLE_COSMETICS})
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

      {/* ==================== SUB-TAB 1: SQUAD RECRUITMENT, FIXED DECK LOADOUT & DATACARDS ==================== */}
      {subTab === 'recruit' && (
        <div className="hub-armory-split">
          {/* LEFT RAIL: All 9 Official Kill Teams */}
          <aside className="hub-armory-roster-list" aria-label="杀戮小队编制列表">
            {ROSTER_UNLOCK_CATALOG.map((meta) => {
              const roster = ALL_ROSTERS.find((r) => r.id === meta.rosterId);
              if (!roster) return null;
              const group = FACTION_GROUPS.find((g) => g.id === meta.factionId);
              const unlocked = isRosterUnlocked(profile, meta.rosterId);
              const isSelectedActive = selectedRosterId === meta.rosterId;
              const isInspected = inspectedBaseRoster.id === meta.rosterId;
              const shortfall = Math.max(0, meta.priceGold - profile.gold);

              return (
                <article
                  key={meta.rosterId}
                  id={`armory-roster-card-${meta.rosterId}`}
                  className={`hub-roster-list-item ${unlocked ? 'unlocked' : 'locked'} ${
                    isSelectedActive ? 'is-deployed' : ''
                  } ${isInspected ? 'is-inspected' : ''}`}
                  onClick={() => handleSelectRosterForInspection(meta.rosterId)}
                >
                  <div className="hub-rli-top">
                    {group && (
                      <img
                        src={getFactionEmblemDataUrl(
                          group.emblemType,
                          group.bannerColor
                        )}
                        alt={group.name}
                        className="kt-chibi-img hub-rli-emblem"
                      />
                    )}
                    <div className="hub-rli-meta">
                      <div className="hub-rli-title-row">
                        <h3>{stripLeadingEmojiNoise(meta.name)}</h3>
                        {isSelectedActive && (
                          <span className="hub-status-pill active">出战中</span>
                        )}
                        {!unlocked && (
                          <span className="hub-status-pill price">
                            {meta.priceGold} 金币
                          </span>
                        )}
                      </div>
                      <div className="hub-rli-sub">
                        <span>{meta.tierLabel}</span>
                        <span>· {roster.operatives.length} 名特工</span>
                        <span>· {roster.ploys.length} 项计谋</span>
                      </div>
                    </div>
                  </div>

                  <div className="hub-rli-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      id={`preview-datacards-${meta.rosterId}`}
                      type="button"
                      className="hub-btn-subtle hub-rli-btn"
                      onClick={() =>
                        handleSelectRosterForInspection(meta.rosterId, 'datacards')
                      }
                    >
                      查看完整数据卡与团策
                    </button>

                    {unlocked ? (
                      <button
                        id={`equip-roster-${meta.rosterId}`}
                        type="button"
                        className={
                          isSelectedActive
                            ? 'hub-btn-active-tag hub-rli-btn'
                            : 'hub-btn-brass hub-rli-btn'
                        }
                        onClick={() => {
                          sfx.playClick();
                          onSelectActiveRoster(meta.rosterId);
                          setInspectedRosterId(meta.rosterId);
                          showToast(
                            'ok',
                            `已切换当前出战小队为【${stripLeadingEmojiNoise(meta.name)}】。`
                          );
                        }}
                      >
                        {isSelectedActive ? '当前出战' : '设为出战'}
                      </button>
                    ) : shortfall === 0 ? (
                      <button
                        id={`unlock-roster-${meta.rosterId}`}
                        type="button"
                        className="hub-btn-gold hub-rli-btn"
                        onClick={() => handleUnlockRoster(meta.rosterId, meta.name)}
                      >
                        {meta.priceGold} 金币解锁
                      </button>
                    ) : (
                      <button
                        id={`unlock-roster-${meta.rosterId}`}
                        type="button"
                        className="hub-btn-shortfall hub-rli-btn"
                        onClick={() => handleUnlockRoster(meta.rosterId, meta.name)}
                        title={`当前拥有 ${profile.gold} 金币，需要 ${meta.priceGold} 金币`}
                      >
                        还差 {shortfall} 金币
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </aside>

          {/* RIGHT WORKSPACE: Active / Inspected Squad Loadout + killteam.cn Datacards */}
          <section className="hub-armory-workspace" aria-label="小队配装与数据卡工作区">
            {/* Workspace Header */}
            <div className="hub-aw-header">
              <div className="hub-aw-identity">
                <img
                  src={getFactionEmblemDataUrl(
                    inspectedGroup.emblemType,
                    inspectedGroup.bannerColor
                  )}
                  alt={inspectedGroup.name}
                  className="kt-chibi-img hub-aw-emblem"
                />
                <div className="hub-aw-title-block">
                  <div className="hub-aw-title-row">
                    <h3>{stripLeadingEmojiNoise(inspectedMeta.name)}</h3>
                    <span className="hub-aw-en">{inspectedMeta.nameEn}</span>
                    {inspectedUnlocked ? (
                      <span className="hub-owned-badge">
                        {inspectedMeta.isStarterFree ? '免费首发' : '已招募'}
                      </span>
                    ) : (
                      <span className="hub-price-tag">
                        {inspectedMeta.priceGold} 金币解锁
                      </span>
                    )}
                  </div>
                  <p className="hub-aw-summary">{inspectedMeta.archetypeSummary}</p>
                </div>
              </div>

              <div className="hub-aw-cta-group">
                {inspectedUnlocked ? (
                  <button
                    type="button"
                    className={
                      inspectedIsSelected ? 'hub-btn-active-tag' : 'hub-btn-brass'
                    }
                    onClick={() => {
                      sfx.playClick();
                      onSelectActiveRoster(inspectedBaseRoster.id);
                      showToast(
                        'ok',
                        `已切换出战小队为【${stripLeadingEmojiNoise(inspectedMeta.name)}】。`
                      );
                    }}
                  >
                    {inspectedIsSelected ? '当前出战小队' : '设为出战小队'}
                  </button>
                ) : inspectedShortfall === 0 ? (
                  <button
                    type="button"
                    className="hub-btn-gold"
                    onClick={() =>
                      handleUnlockRoster(inspectedBaseRoster.id, inspectedMeta.name)
                    }
                  >
                    {inspectedMeta.priceGold} 金币立即招募
                  </button>
                ) : (
                  <button
                    type="button"
                    className="hub-btn-shortfall"
                    onClick={() =>
                      handleUnlockRoster(inspectedBaseRoster.id, inspectedMeta.name)
                    }
                  >
                    还差 {inspectedShortfall} 金币 · 试炼/对弈获取
                  </button>
                )}
              </div>
            </div>

            {/* Faction Rule Strip */}
            <div className="hub-aw-faction-rule">
              <div className="hub-aw-rule-head">
                <strong>
                  阵营特性 · {stripLeadingEmojiNoise(inspectedBaseRoster.factionRuleTitle)}
                </strong>
                <button
                  type="button"
                  className="hub-btn-subtle"
                  onClick={() => {
                    sfx.playClick();
                    onOpenRosterInLibrary(inspectedBaseRoster.id);
                  }}
                >
                  在百科中查阅 ▸
                </button>
              </div>
              <p>
                <KtTermText
                  text={stripLeadingEmojiNoise(inspectedBaseRoster.factionRuleDesc)}
                  onSelectTerm={handleSelectArmoryTerm}
                  activeEntryId={activeArmoryRule?.id ?? null}
                />
              </p>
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

            {/* Inner Workspace Mode Tabs: Fixed Loadout vs Full Datacards & Ploys */}
            <div className="hub-aw-mode-bar" role="tablist" aria-label="工作区视图">
              <button
                id="armory-mode-loadout"
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'loadout'}
                className={`hub-aw-mode-btn ${
                  workspaceMode === 'loadout' ? 'active' : ''
                }`}
                onClick={() => {
                  sfx.playClick();
                  setWorkspaceMode('loadout');
                }}
              >
                固定军表配装 ({totalSquadEp}/{MAX_PERSONAL_EP} EP)
              </button>
              <button
                id="armory-mode-datacards"
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'datacards'}
                className={`hub-aw-mode-btn ${
                  workspaceMode === 'datacards' ? 'active' : ''
                }`}
                onClick={() => {
                  sfx.playClick();
                  setWorkspaceMode('datacards');
                }}
              >
                完整数据卡与团策 ({inspectedBaseRoster.operatives.length}人 ·{' '}
                {inspectedBaseRoster.ploys.length}计谋)
              </button>
            </div>

            {/* MODE A: FIXED DECK LOADOUT (AUTO-SAVE) */}
            {workspaceMode === 'loadout' && (
              <div className="hub-aw-loadout-body">
                {!inspectedUnlocked && (
                  <div className="hub-locked-preview-note">
                    该小队尚未招募：你可先浏览全部特工配装选项与完整数据卡，解锁后将自动保存为你的出战固定军表。
                  </div>
                )}

                <div className="hub-loadout-toolbar">
                  <div className="hub-ep-meter-group">
                    <span className="hub-ep-badge">
                      总军备 {totalSquadEp} / {MAX_PERSONAL_EP} EP
                    </span>
                    <span className="hub-autosave-tag">
                      {inspectedUnlocked ? '改动即时自动保存' : '预览模式'}
                    </span>
                  </div>
                  <div className="hub-loadout-tool-btns">
                    <button
                      type="button"
                      className="hub-btn-subtle"
                      onClick={handleApplyRecommendedLoadout}
                    >
                      官方推荐满配
                    </button>
                    <button
                      type="button"
                      className="hub-btn-subtle"
                      onClick={handleClearLoadout}
                    >
                      清空装备
                    </button>
                  </div>
                </div>

                {/* Shared Universal Equipment Pool (1 EP each) */}
                <div className="hub-shared-eq-box">
                  <div className="hub-shared-eq-head">
                    <strong>全队通用军备（每项 1 EP，与单兵圣物共享 4 EP 上限）</strong>
                    <span>已选 {activeSharedEquipment.length} 件</span>
                  </div>
                  <div className="hub-shared-eq-grid">
                    {EQUIPMENT_CARDS.map((eq) => {
                      const active = activeSharedEquipment.includes(eq.id);
                      const disabled =
                        !active && totalSquadEp + 1 > MAX_PERSONAL_EP;
                      const meta = getEquipmentRichMeta(eq.id);
                      return (
                        <button
                          key={eq.id}
                          id={`armory-shared-eq-${eq.id}`}
                          type="button"
                          disabled={disabled}
                          className={`hub-shared-eq-chip ${active ? 'active' : ''}`}
                          onClick={() => handleToggleSharedEquipment(eq.id)}
                          title={meta.howToUse || eq.summary}
                        >
                          <div className="hub-seq-top">
                            <strong>{stripLeadingEmojiNoise(eq.name)}</strong>
                            <span>{active ? '已配' : '1 EP'}</span>
                          </div>
                          <small>
                            {stripLeadingEmojiNoise(meta.shortSpec || eq.summary)}
                          </small>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Per-Operative Weapon Options, Personal Faction Gear & Initial Stance */}
                <div className="hub-preset-ops-grid">
                  {inspectedBaseRoster.operatives.map((origOp, idx) => {
                    const custOp =
                      inspectedCustomRoster.operatives[idx] || origOp;
                    const opCfg = currentSquadCustom[origOp.templateId] ?? {};
                    const selectedWepOpt = opCfg.weaponOptionId ?? 'default';
                    const equippedIds = opCfg.personalGearIds ?? [];
                    const initOrder: OrderState =
                      opCfg.initialOrder ?? 'conceal';
                    const weaponOptions = getOperativeWeaponOptions(origOp);
                    const availableGear =
                      getAvailablePersonalWargearForOperative(
                        inspectedBaseRoster.factionId,
                        origOp,
                        custOp.weapons
                      );
                    const isCardOpen = Boolean(expandedOpIds[origOp.templateId]);

                    return (
                      <div key={origOp.templateId} className="hub-preset-op-card">
                        <div className="hub-preset-op-head">
                          <button
                            type="button"
                            className="hub-preset-op-id"
                            onClick={() => {
                              sfx.playClick();
                              setExpandedOpIds((prev) => ({
                                ...prev,
                                [origOp.templateId]: !prev[origOp.templateId],
                              }));
                            }}
                          >
                            <img
                              src={getOperativeDataUrl(
                                custOp,
                                false,
                                inspectedSkinId
                              )}
                              alt={custOp.shortName}
                              className="kt-chibi-img hub-preset-avatar"
                            />
                            <div>
                              <strong>{stripLeadingEmojiNoise(custOp.name)}</strong>
                              <small>
                                耐伤 {custOp.wounds} · 移动 {custOp.move}&quot; · 豁免{' '}
                                {custOp.save}+ · APL {custOp.apl}
                              </small>
                            </div>
                          </button>

                          <div className="hub-preset-head-right">
                            <div className="order-mini-toggle-group">
                              <button
                                type="button"
                                className={`order-mini-toggle conceal ${
                                  initOrder === 'conceal' ? 'active' : ''
                                }`}
                                onClick={() => {
                                  sfx.playClick();
                                  updateOperativeCustom(
                                    origOp.templateId,
                                    (prev) => ({
                                      ...prev,
                                      initialOrder: 'conceal',
                                    })
                                  );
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
                                  updateOperativeCustom(
                                    origOp.templateId,
                                    (prev) => ({
                                      ...prev,
                                      initialOrder: 'engage',
                                    })
                                  );
                                }}
                              >
                                ▲ 交战
                              </button>
                            </div>
                          </div>
                        </div>

                        {weaponOptions.length > 1 && (
                          <div className="hub-preset-row">
                            <small>主副武备</small>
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
                                    updateOperativeCustom(
                                      origOp.templateId,
                                      (prev) => ({
                                        ...prev,
                                        weaponOptionId: wOpt.id,
                                        personalGearIds: (
                                          prev.personalGearIds ?? []
                                        ).filter((gid) => {
                                          const g = getPersonalWargearById(gid);
                                          return !(g?.requiresRanged && !hasRanged);
                                        }),
                                      })
                                    );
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
                            <small>专属圣物</small>
                            <div className="hub-preset-pills">
                              {availableGear.map((gItem) => {
                                const isOn = equippedIds.includes(gItem.id);
                                const cantAfford =
                                  !isOn &&
                                  (totalSquadEp + gItem.epCost > MAX_PERSONAL_EP ||
                                    equippedIds.length >= 2);
                                return (
                                  <button
                                    key={gItem.id}
                                    type="button"
                                    disabled={cantAfford}
                                    className={`hub-tiny-pill ${isOn ? 'active' : ''}`}
                                    onClick={() => {
                                      sfx.playClick();
                                      updateOperativeCustom(
                                        origOp.templateId,
                                        (prev) => {
                                          const list = prev.personalGearIds ?? [];
                                          return {
                                            ...prev,
                                            personalGearIds: isOn
                                              ? list.filter((x) => x !== gItem.id)
                                              : [...list, gItem.id],
                                          };
                                        }
                                      );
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

                        <div className="hub-preset-card-foot">
                          <button
                            type="button"
                            className="hub-inline-link-btn"
                            onClick={() => {
                              sfx.playClick();
                              setExpandedOpIds((prev) => ({
                                ...prev,
                                [origOp.templateId]: !prev[origOp.templateId],
                              }));
                            }}
                          >
                            {isCardOpen ? '收起数据卡 ▴' : '展开完整数据卡 ▾'}
                          </button>
                          <button
                            type="button"
                            className="hub-inline-link-btn"
                            onClick={() => {
                              sfx.playClick();
                              onInspectOperative(custOp, inspectedCustomRoster);
                            }}
                          >
                            弹窗查卡 ▸
                          </button>
                        </div>

                        {isCardOpen && (
                          <div className="hub-inline-datacard-wrap">
                            <KtOperativeCard
                              template={custOp}
                              factionLabel={stripLeadingEmojiNoise(
                                inspectedCustomRoster.name
                              )}
                              skinId={inspectedSkinId}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* MODE B: FULL KILLTEAM.CN DATACARDS & PLOYS PREVIEW (UNLOCK NOT REQUIRED) */}
            {workspaceMode === 'datacards' && (
              <div className="hub-aw-datacards-body">
                {inspectedBaseRoster.subOptions &&
                  inspectedBaseRoster.subOptions.length > 0 && (
                    <div className="hub-rpd-subopts">
                      <strong>
                        {stripLeadingEmojiNoise(
                          inspectedBaseRoster.subOptionsTitle || '阵营教条'
                        )}
                      </strong>
                      <div className="hub-rpd-tags">
                        {inspectedBaseRoster.subOptions.map((opt) => (
                          <span
                            key={opt.id}
                            className="hub-rpd-tag"
                            title={opt.description}
                          >
                            {stripLeadingEmojiNoise(opt.name)}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                <div className="hub-rpd-ploys-grid">
                  {inspectedBaseRoster.ploys.map((p) => (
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

                <div className="hub-aw-datacards-list">
                  {inspectedCustomRoster.operatives.map((op, idx) => (
                    <KtOperativeCard
                      key={op.templateId}
                      template={op}
                      factionLabel={stripLeadingEmojiNoise(
                        inspectedCustomRoster.name
                      )}
                      skinId={inspectedSkinId}
                      collapsible
                      defaultExpanded={idx === 0}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>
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

        return (
          <div className="hub-cosmetics-layout">
            {/* Live Interactive Chibi + Pedestal + Map-Theme + Dice Preview Stage */}
            <section
              className="hub-preview-stage"
              style={{ background: previewMapObj.previewGradient }}
            >
              <div className="hub-stage-top">
                <span className="hub-stage-badge">
                  地图主题：{previewMapObj.name}
                </span>
                <span className="hub-stage-p2w-pill">
                  纯外观零数值 · 底座透光率{' '}
                  {Math.round(previewPedestalObj.centerAlpha * 100)}%
                </span>
              </div>

              <div className="hub-stage-center">
                <div className="hub-stage-miniature">
                  <img
                    src={getOperativeDataUrl(
                      previewOperative,
                      false,
                      previewSkinObj.id
                    )}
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
                    {isPreviewSkinEquipped ? '已穿戴涂装' : '预览涂装'}：
                    <strong>{previewSkinObj.name}</strong>
                  </span>
                  <span>
                    {isPreviewPedestalEquipped ? '已装备底座' : '预览底座'}：
                    <strong>{previewPedestalObj.name}</strong>
                  </span>
                  <span>
                    {isPreviewVfxEquipped ? '已装备特效' : '预览特效'}：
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
                      {FACTION_TRYON_LABELS[fg.id] ?? fg.name}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* 4 Category Pills */}
            <div className="hub-cosmetic-cat-bar">
              {(
                [
                  ['team_skin', `小队涂装 (${TEAM_SKINS.length})`],
                  ['pedestal', `微缩底座 (${PEDESTAL_STYLES.length})`],
                  ['combat_vfx', `特效与骰子 (${COMBAT_VFX_STYLES.length})`],
                  ['map_theme', `地图主题 (${MAP_THEMES.length})`],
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

            {/* Category 1: Team Skins */}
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
                      {fg.name}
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
                            {owned ? '已拥有' : `${skin.priceGold} 金币`}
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
                              {equipped ? '已穿戴' : '穿戴涂装'}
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
                              {skin.priceGold} 金币解锁并穿戴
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
                              还差 {shortfall} 金币
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* Category 2: Miniature Glass Pedestals */}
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
                          {owned ? '已拥有' : `${ped.priceGold} 金币`}
                        </span>
                      </div>

                      <h4>{ped.name}</h4>
                      <p>{ped.description}</p>
                      {ped.unlockHint && (
                        <div className="hub-cc-hint">{ped.unlockHint}</div>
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
                            {equipped ? '已装备' : '装备底座'}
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
                            {ped.priceGold} 金币解锁并装备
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
                            还差 {shortfall} 金币
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Category 3: Combat VFX & Dice Packs */}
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
                          {owned ? '已拥有' : `${vfx.priceGold} 金币`}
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
                            {equipped ? '已装备' : '装备特效与骰子'}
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
                            {vfx.priceGold} 金币解锁并装备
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
                            还差 {shortfall} 金币
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Category 4: Killzone Map Themes */}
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
                        <span>{owned ? '已拥有' : `${theme.priceGold} 金币`}</span>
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
                            {equipped ? '已装备' : '装备地图主题'}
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
                            {theme.priceGold} 金币解锁并装备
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
                            还差 {shortfall} 金币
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
    </div>
  );
};
