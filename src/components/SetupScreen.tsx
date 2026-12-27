import React, { useEffect, useMemo, useState } from 'react';
import type {
  AiDifficulty,
  CritOpCard,
  EquipmentId,
  FactionGroup,
  GameMode,
  GameState,
  KillzoneMap,
  MatchClockConfig,
  OperativeTemplate,
  OrderState,
  PrimaryOpChoice,
  RosterDefinition,
  RosterVariantId,
  SquadCustomConfig,
  TacOpCard,
  TeamSide,
} from '../types/game';
import {
  ALL_ROSTERS,
  FACTION_GROUPS,
  ROSTER_PLAGUE_MARINES,
} from '../data/factions';
import {
  EQUIPMENT_CARDS,
  getEquipmentRichMeta,
  getOperativeWargearTags,
} from '../data/equipment';
import {
  ARMAGEDDON_MAP_IDS,
  MAX_PERSONAL_EP,
  applySquadCustomizationsToRoster,
  getAvailablePersonalWargearForOperative,
  getCritOpDiceBadge,
  getFactionEquipmentPool,
  getKillzoneDiceBadge,
  getOperativeWeaponOptions,
  getPersonalWargearById,
  getTotalSpentPersonalEp,
  getTotalSquadEpSpent,
  isArmageddonMapId,
  resolveCritOpFromD6,
  resolveKillzoneFromD6,
} from '../data/loadouts';
import {
  COMMANDER_ACCOUNT_STORAGE_KEY,
  type CommanderAccountProfile,
  LEGACY_PROFILE_STORAGE_KEY,
  buildMatchCosmeticsFromProfile,
  buildQuickPlayBattleState,
  claimDailyChestTier,
  createDefaultCommanderAccount,
  getDailyChestStatuses,
  isRosterUnlocked,
  normalizeCommanderAccount,
  resolveSelectablePlayerRosterId,
} from '../data/commanderProgression';
import {
  DEFAULT_SKIN_ID,
  ROSTER_UNLOCK_CATALOG,
} from '../data/cosmetics';
import { BOOTCAMP_STAGES, buildBootcampStageState } from '../data/bootcamp';
import { ENDGAME_PUZZLES, getRankInfoFromElo } from '../data/matchmaking';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import { rollD6 } from '../engine/combat';
import { createInitialGameState } from '../engine/gameLogic';
import { sfx } from '../engine/sfx';
import { apiClient, platformShare, platformStorage } from '../platform';
import {
  getFactionEmblemDataUrl,
  getFactionHeroDataUrl,
  getOperativeDataUrl,
} from '../renderer/pixelSprites';
import { CampDioramaCanvas } from '../game/scenes/CampDioramaCanvas';
import { PixelD6Cube } from './PixelDiceRoller';
import { OperativeDetailModal } from './OperativeDetailModal';
import { CodexModal } from './CardsAndCodexModal';
import { KillzonePreviewSvg } from './KillzonePreviewSvg';
import {
  TacticalLibraryModal,
  type TacticalLibraryTab,
} from './TacticalLibraryModal';
import { LlmAiConfigModal } from './LlmAiConfigModal';
import { TopAccountBar } from './TopAccountBar';
import { AccountAuthModal } from './AccountAuthModal';
import {
  ArmoryAndShopPanel,
  type ArmorySubTab,
} from './ArmoryAndShopPanel';
import {
  BootcampAndPuzzlesPanel,
  TUTORIAL_DISMISSED_STORAGE_KEY,
} from './BootcampAndPuzzlesPanel';
import { CommanderCareerPanel } from './CommanderCareerPanel';
import {
  UI_THEME_CHANGE_EVENT,
  UI_THEME_STORAGE_KEY,
  UiThemeSwitcher,
  type UiThemeVariant,
} from './UiThemeSwitcher';
import './hub-v2.css';

export interface SetupScreenProps {
  onStartBattleState: (initialState: GameState) => void;
  accountProfile?: CommanderAccountProfile;
  onAccountProfileChange?: (next: CommanderAccountProfile) => void;
}

type HubPrimaryTab = 'battle' | 'bootcamp' | 'armory' | 'career';
type AdvancedWizardStep = 'closed' | 'squad' | 'pvp_handover' | 'pvp_p2' | 'mission';
type ClockPresetId = 'standard_60_180' | 'long_90_300' | 'unlimited';

const CLOCK_PRESETS: Record<ClockPresetId, MatchClockConfig> = {
  standard_60_180: {
    enabled: true,
    stepSeconds: 60,
    reserveSeconds: 180,
    blitzSeconds: 10,
  },
  long_90_300: {
    enabled: true,
    stepSeconds: 90,
    reserveSeconds: 300,
    blitzSeconds: 10,
  },
  unlimited: {
    enabled: false,
    stepSeconds: 0,
    reserveSeconds: 0,
    blitzSeconds: 10,
  },
};

function loadStandaloneCommanderAccount(): CommanderAccountProfile {
  const savedV2 = platformStorage.getJson<unknown>(
    COMMANDER_ACCOUNT_STORAGE_KEY,
    null
  );
  if (savedV2) {
    return normalizeCommanderAccount(savedV2);
  }
  const legacyV1 = platformStorage.getJson<unknown>(
    LEGACY_PROFILE_STORAGE_KEY,
    null
  );
  if (legacyV1) {
    const migrated = normalizeCommanderAccount(legacyV1);
    platformStorage.setJson(COMMANDER_ACCOUNT_STORAGE_KEY, migrated);
    return migrated;
  }
  const fresh = createDefaultCommanderAccount();
  platformStorage.setJson(COMMANDER_ACCOUNT_STORAGE_KEY, fresh);
  return fresh;
}

export const SetupScreen: React.FC<SetupScreenProps> = ({
  onStartBattleState,
  accountProfile,
  onAccountProfileChange,
}) => {
  // Controlled or standalone Commander Account Profile
  const [internalProfile, setInternalProfile] = useState<CommanderAccountProfile>(
    () => accountProfile ?? loadStandaloneCommanderAccount()
  );
  const profile = accountProfile ?? internalProfile;

  const commitProfileUpdate = (next: CommanderAccountProfile) => {
    platformStorage.setJson(COMMANDER_ACCOUNT_STORAGE_KEY, next);
    if (!accountProfile) {
      setInternalProfile(next);
    }
    onAccountProfileChange?.(next);
  };

  const rankInfo = useMemo(
    () => getRankInfoFromElo(profile.stats.elo),
    [profile.stats.elo]
  );

  // 4-Tab Home Hub Navigation
  const [activeHubTab, setActiveHubTab] = useState<HubPrimaryTab>('battle');
  const [armoryInitialSubTab, setArmoryInitialSubTab] =
    useState<ArmorySubTab>('recruit');
  const [hubToast, setHubToast] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);

  // Collapsible KT3E Advanced Setup & Blind 2P Hotseat State
  const [advancedStep, setAdvancedStep] = useState<AdvancedWizardStep>('closed');

  const [mode, setMode] = useState<GameMode>('pve');
  const [isRankedMatch, setIsRankedMatch] = useState<boolean>(true);
  const [clockPreset, setClockPreset] = useState<ClockPresetId>('standard_60_180');
  const activeClockConfig = CLOCK_PRESETS[clockPreset];
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>('veteran');
  const [coachMode, setCoachMode] = useState<boolean>(true);
  const [soundMuted, setSoundMuted] = useState<boolean>(sfx.muted);

  const [selectedRosterIdRaw, setSelectedRosterIdRaw] =
    useState<RosterVariantId>('sw_wolf_scouts');
  const selectedRosterId = resolveSelectablePlayerRosterId(
    profile,
    selectedRosterIdRaw
  );

  const [enemyFactionId, setEnemyFactionId] = useState<FactionGroup['id']>(
    ROSTER_PLAGUE_MARINES.factionId
  );
  const [enemyRosterId, setEnemyRosterId] = useState<RosterVariantId>(
    ROSTER_PLAGUE_MARINES.id
  );

  // Pre-game Roll Map & Roll Crit Op state
  const [killzoneId, setKillzoneId] = useState<KillzoneMap['id']>('volkus');
  const [critOpId, setCritOpId] = useState<CritOpCard['id']>('transmission');
  const [mapRollVal, setMapRollVal] = useState<number | undefined>(undefined);
  const [critRollVal, setCritRollVal] = useState<number | undefined>(undefined);
  const [rollingMap, setRollingMap] = useState<boolean>(false);
  const [rollingCrit, setRollingCrit] = useState<boolean>(false);
  const [manualMissionPick, setManualMissionPick] = useState<boolean>(false);

  // Tac Op & Secret Primary Bet
  const [selectedTacOpId, setSelectedTacOpId] =
    useState<TacOpCard['id']>('stalk_target');
  const [enemyTacOpId, setEnemyTacOpId] =
    useState<TacOpCard['id']>('central_control');
  const [primaryOp, setPrimaryOp] = useState<PrimaryOpChoice>('crit');
  const [enemyPrimaryOp, setEnemyPrimaryOp] = useState<PrimaryOpChoice>('crit');

  // Unified 4 EP Equipment Pool
  const [playerEquipment, setPlayerEquipment] = useState<EquipmentId[]>([
    'eq_smoke_grenade',
    'eq_purity_talisman',
  ]);
  const [squadCustomByRoster, setSquadCustomByRoster] = useState<
    Record<string, SquadCustomConfig>
  >({
    sw_wolf_scouts: {
      ws_pack_leader: {
        personalGearIds: ['sw_wolfteeth_necklace'],
        initialOrder: 'conceal',
      },
      ws_trapmaster: {
        personalGearIds: ['sw_purity_seal'],
        initialOrder: 'conceal',
      },
    },
    sw_strike_pack: {
      sw_wg_leader: {
        personalGearIds: ['sw_wolfteeth_necklace'],
        initialOrder: 'conceal',
      },
      sw_headtaker: {
        personalGearIds: ['sw_purity_seal'],
        initialOrder: 'conceal',
      },
    },
  });

  const [enemyEquipment, setEnemyEquipment] = useState<EquipmentId[]>([
    'eq_frag_pack',
    'eq_climbing_rope',
  ]);
  const [enemySquadCustomByRoster, setEnemySquadCustomByRoster] = useState<
    Record<string, SquadCustomConfig>
  >({
    pm_bubonic: {
      pm_champion: {
        personalGearIds: ['pm_bellow_bell'],
        initialOrder: 'conceal',
      },
    },
  });

  // Online Room PVP state (100% platform.apiClient & platform.share!)
  const [roomHostCode, setRoomHostCode] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState<string>(
    () => platformShare.getBootRoomInviteCode() ?? ''
  );
  const [roomStatusMsg, setRoomStatusMsg] = useState<string | null>(null);
  const [showInlineRoomBox, setShowInlineRoomBox] = useState<boolean>(() =>
    Boolean(platformShare.getBootRoomInviteCode())
  );
  const [showFriendDrawer, setShowFriendDrawer] = useState<boolean>(() =>
    Boolean(platformShare.getBootRoomInviteCode())
  );
  const [showDailyChestPopover, setShowDailyChestPopover] =
    useState<boolean>(false);
  const [campSelectedOpId, setCampSelectedOpId] = useState<string | null>(null);

  // Live UI Theme sync for CampDioramaCanvas (tracks arcade vs glass from UiThemeSwitcher)
  const [uiTheme, setUiTheme] = useState<UiThemeVariant>(() => {
    try {
      const search = globalThis.location?.search;
      if (search) {
        const raw = new URLSearchParams(search).get('ui')?.trim().toLowerCase();
        if (raw === 'b' || raw === 'glass') return 'glass';
        if (raw === 'a' || raw === 'arcade') return 'arcade';
      }
    } catch {
      // Ignore restricted location access
    }
    if (typeof document !== 'undefined') {
      const attr =
        document.documentElement?.getAttribute('data-ui-theme') ??
        document.documentElement?.getAttribute('data-kt-ui');
      if (attr === 'glass' || attr === 'arcade') return attr;
    }
    return platformStorage.getItem(UI_THEME_STORAGE_KEY) === 'glass'
      ? 'glass'
      : 'arcade';
  });

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-ui-theme', uiTheme);
      document.documentElement.setAttribute('data-kt-ui', uiTheme);
    }
  }, [uiTheme]);

  useEffect(() => {
    const onThemeChange = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (detail === 'arcade' || detail === 'glass') {
        setUiTheme((prev) => (prev === detail ? prev : detail));
      }
    };
    globalThis.addEventListener?.(UI_THEME_CHANGE_EVENT, onThemeChange);
    return () => {
      globalThis.removeEventListener?.(UI_THEME_CHANGE_EVENT, onThemeChange);
    };
  }, []);

  // Modals & Inspection
  const [mobileStep1Tab, setMobileStep1Tab] = useState<'team' | 'loadout'>('team');
  const [inspectTarget, setInspectTarget] = useState<{
    template: OperativeTemplate;
    roster: RosterDefinition;
    equipment?: EquipmentId[];
  } | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showCodex, setShowCodex] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showLlmModal, setShowLlmModal] = useState(false);
  const [libraryTab, setLibraryTab] = useState<TacticalLibraryTab>('maps');
  const [libraryRosterId, setLibraryRosterId] = useState<RosterVariantId | undefined>(
    undefined
  );

  const [playerSubOptionByRoster, setPlayerSubOptionByRoster] = useState<
    Record<string, string>
  >({});
  const [enemySubOptionByRoster, setEnemySubOptionByRoster] = useState<
    Record<string, string>
  >({});

  const openLibrary = (
    tab: TacticalLibraryTab = 'maps',
    rosterId?: RosterVariantId
  ) => {
    sfx.playClick();
    setLibraryTab(tab);
    setLibraryRosterId(rosterId);
    setShowLibrary(true);
  };

  const switchHubTab = (nextTab: HubPrimaryTab) => {
    sfx.playClick();
    setActiveHubTab(nextTab);
    if (nextTab !== 'battle') {
      setAdvancedStep('closed');
      setShowFriendDrawer(false);
      setShowDailyChestPopover(false);
    }
  };

  const jumpToArmory = (sub: ArmorySubTab = 'recruit') => {
    sfx.playClick();
    setArmoryInitialSubTab(sub);
    setActiveHubTab('armory');
    setAdvancedStep('closed');
    setShowFriendDrawer(false);
    setShowDailyChestPopover(false);
  };

  const isEditingEnemy = mode === 'pvp' && advancedStep === 'pvp_p2';

  // ==================== 1P BLUE DERIVED ROSTER & EP ====================
  const basePlayerRoster = useMemo(
    () => ALL_ROSTERS.find((r) => r.id === selectedRosterId) || ALL_ROSTERS[0],
    [selectedRosterId]
  );

  const activeSquadCustom: SquadCustomConfig = useMemo(
    () =>
      squadCustomByRoster[basePlayerRoster.id] ??
      profile.savedLoadouts[basePlayerRoster.id] ??
      {},
    [squadCustomByRoster, profile.savedLoadouts, basePlayerRoster.id]
  );

  const playerRoster = useMemo(
    () => applySquadCustomizationsToRoster(basePlayerRoster, activeSquadCustom),
    [basePlayerRoster, activeSquadCustom]
  );

  const factionEquipmentPool = useMemo(
    () => getFactionEquipmentPool(basePlayerRoster.factionId),
    [basePlayerRoster.factionId]
  );

  const spentFactionEp = useMemo(
    () => getTotalSpentPersonalEp(basePlayerRoster, activeSquadCustom),
    [basePlayerRoster, activeSquadCustom]
  );

  const totalSquadEp = useMemo(
    () =>
      getTotalSquadEpSpent(
        basePlayerRoster,
        activeSquadCustom,
        playerEquipment.length
      ),
    [basePlayerRoster, activeSquadCustom, playerEquipment.length]
  );

  const carrierMapByGearId = useMemo(() => {
    const map: Record<string, OperativeTemplate[]> = {};
    for (const op of basePlayerRoster.operatives) {
      const gIds = activeSquadCustom[op.templateId]?.personalGearIds ?? [];
      for (const gid of gIds) {
        if (!map[gid]) map[gid] = [];
        map[gid].push(op);
      }
    }
    return map;
  }, [basePlayerRoster, activeSquadCustom]);

  // ==================== 2P RED DERIVED ROSTER & EP ====================
  const enemyRoster = useMemo(
    () => ALL_ROSTERS.find((r) => r.id === enemyRosterId) || ALL_ROSTERS[2],
    [enemyRosterId]
  );

  const activeEnemySquadCustom: SquadCustomConfig = useMemo(
    () => enemySquadCustomByRoster[enemyRoster.id] ?? {},
    [enemySquadCustomByRoster, enemyRoster.id]
  );

  const customizedEnemyRoster = useMemo(
    () => applySquadCustomizationsToRoster(enemyRoster, activeEnemySquadCustom),
    [enemyRoster, activeEnemySquadCustom]
  );

  const enemyFactionEquipmentPool = useMemo(
    () => getFactionEquipmentPool(enemyRoster.factionId),
    [enemyRoster.factionId]
  );

  const enemySpentFactionEp = useMemo(
    () => getTotalSpentPersonalEp(enemyRoster, activeEnemySquadCustom),
    [enemyRoster, activeEnemySquadCustom]
  );

  const enemyTotalSquadEp = useMemo(
    () =>
      getTotalSquadEpSpent(
        enemyRoster,
        activeEnemySquadCustom,
        enemyEquipment.length
      ),
    [enemyRoster, activeEnemySquadCustom, enemyEquipment.length]
  );

  const enemyCarrierMapByGearId = useMemo(() => {
    const map: Record<string, OperativeTemplate[]> = {};
    for (const op of enemyRoster.operatives) {
      const gIds = activeEnemySquadCustom[op.templateId]?.personalGearIds ?? [];
      for (const gid of gIds) {
        if (!map[gid]) map[gid] = [];
        map[gid].push(op);
      }
    }
    return map;
  }, [enemyRoster, activeEnemySquadCustom]);

  // ==================== TAC OPS & MISSION MEMOS ====================
  const availableTacOps = useMemo(
    () => TAC_OPS.filter((t) => basePlayerRoster.archetypes.includes(t.archetype)),
    [basePlayerRoster]
  );

  const availableEnemyTacOps = useMemo(
    () => TAC_OPS.filter((t) => enemyRoster.archetypes.includes(t.archetype)),
    [enemyRoster]
  );

  const activeTacOp = useMemo(
    () =>
      availableTacOps.find((t) => t.id === selectedTacOpId) ||
      availableTacOps[0] ||
      TAC_OPS[0],
    [availableTacOps, selectedTacOpId]
  );

  const activeEnemyTacOp = useMemo(
    () =>
      availableEnemyTacOps.find((t) => t.id === enemyTacOpId) ||
      availableEnemyTacOps[0] ||
      TAC_OPS[2],
    [availableEnemyTacOps, enemyTacOpId]
  );

  const activeKillzone = useMemo(
    () => KILLZONES.find((k) => k.id === killzoneId) || KILLZONES[0],
    [killzoneId]
  );

  const activeCritOp = useMemo(
    () => CRIT_OPS.find((c) => c.id === critOpId) || CRIT_OPS[0],
    [critOpId]
  );

  const recommendedTacOpId = useMemo(() => {
    if (killzoneId === 'gallowdark') {
      const sec = availableTacOps.find((t) => t.archetype === 'security');
      if (sec) return sec.id;
    }
    if (critOpId === 'extraction' || critOpId === 'loot') {
      const rec = availableTacOps.find(
        (t) => t.archetype === 'recon' || t.archetype === 'infiltration'
      );
      if (rec) return rec.id;
    }
    return availableTacOps[0]?.id;
  }, [availableTacOps, killzoneId, critOpId]);

  const curBaseRoster = isEditingEnemy ? enemyRoster : basePlayerRoster;
  const curCustomRoster = isEditingEnemy ? customizedEnemyRoster : playerRoster;
  const curSquadCustom = isEditingEnemy ? activeEnemySquadCustom : activeSquadCustom;
  const curEquipment = isEditingEnemy ? enemyEquipment : playerEquipment;
  const curFactionPool = isEditingEnemy
    ? enemyFactionEquipmentPool
    : factionEquipmentPool;
  const curSpentFactionEp = isEditingEnemy ? enemySpentFactionEp : spentFactionEp;
  const curTotalEp = isEditingEnemy ? enemyTotalSquadEp : totalSquadEp;
  const curCarrierMap = isEditingEnemy
    ? enemyCarrierMapByGearId
    : carrierMapByGearId;
  const curFactionId = isEditingEnemy
    ? enemyFactionId
    : basePlayerRoster.factionId;
  const curRosterId = isEditingEnemy ? enemyRosterId : selectedRosterId;
  const curAvailableTacOps = isEditingEnemy ? availableEnemyTacOps : availableTacOps;
  const curActiveTacOp = isEditingEnemy ? activeEnemyTacOp : activeTacOp;
  const curPrimaryOp = isEditingEnemy ? enemyPrimaryOp : primaryOp;

  // Equipped Cosmetics & Faction Emblem for Camp Diorama Showcase
  const equippedPlayerSkinId =
    profile.equippedCosmetics.teamSkinsByFaction[basePlayerRoster.factionId] ??
    DEFAULT_SKIN_ID;
  const activeFactionGroup = useMemo(
    () =>
      FACTION_GROUPS.find((g) => g.id === basePlayerRoster.factionId) ??
      FACTION_GROUPS[0],
    [basePlayerRoster.factionId]
  );
  const activeEmblemUrl = useMemo(
    () =>
      getFactionEmblemDataUrl(
        activeFactionGroup.emblemType,
        activeFactionGroup.bannerColor
      ),
    [activeFactionGroup]
  );

  const dailyChests = useMemo(() => getDailyChestStatuses(profile), [profile]);
  const hasClaimableDailyChest = useMemo(
    () => dailyChests.some((c) => c.state === 'claimable'),
    [dailyChests]
  );
  const unlockedRosters = useMemo(
    () => ALL_ROSTERS.filter((r) => isRosterUnlocked(profile, r.id)),
    [profile]
  );
  const canAffordNewRoster = useMemo(
    () =>
      ROSTER_UNLOCK_CATALOG.some(
        (m) =>
          !isRosterUnlocked(profile, m.rosterId) && profile.gold >= m.priceGold
      ),
    [profile]
  );

  // ==================== D6 ROLL MAP & CRIT OP HANDLERS (globalThis.setTimeout) ====================
  const triggerRollKillzone = () => {
    if (rollingMap) return;
    sfx.playDiceClatter(1);
    setRollingMap(true);
    const val = rollD6();
    globalThis.setTimeout(() => {
      setMapRollVal(val);
      const rolled = resolveKillzoneFromD6(val);
      if (rolled === 'armageddon') {
        const subIdx = Math.floor(Math.random() * ARMAGEDDON_MAP_IDS.length);
        setKillzoneId(ARMAGEDDON_MAP_IDS[subIdx]);
      } else {
        setKillzoneId(rolled);
      }
      setRollingMap(false);
    }, 380);
  };

  const triggerRollCritOp = () => {
    if (rollingCrit) return;
    sfx.playDiceClatter(1);
    setRollingCrit(true);
    const val = rollD6();
    globalThis.setTimeout(() => {
      setCritRollVal(val);
      setCritOpId(resolveCritOpFromD6(val));
      setRollingCrit(false);
    }, 420);
  };

  const triggerRollBothMapAndCrit = () => {
    if (rollingMap || rollingCrit) return;
    sfx.playDiceClatter(2);
    setRollingMap(true);
    setRollingCrit(true);
    const mVal = rollD6();
    const cVal = rollD6();
    globalThis.setTimeout(() => {
      setMapRollVal(mVal);
      const rolled = resolveKillzoneFromD6(mVal);
      if (rolled === 'armageddon') {
        const subIdx = Math.floor(Math.random() * ARMAGEDDON_MAP_IDS.length);
        setKillzoneId(ARMAGEDDON_MAP_IDS[subIdx]);
      } else {
        setKillzoneId(rolled);
      }
      setRollingMap(false);
    }, 360);
    globalThis.setTimeout(() => {
      setCritRollVal(cVal);
      setCritOpId(resolveCritOpFromD6(cVal));
      setRollingCrit(false);
    }, 460);
  };

  // ==================== UNIFIED 4 EP EQUIPMENT & LOADOUT HANDLERS ====================
  const updateOperativeCustom = (
    templateId: string,
    updater: (
      prev: NonNullable<SquadCustomConfig[string]>
    ) => NonNullable<SquadCustomConfig[string]>
  ) => {
    const setter = isEditingEnemy
      ? setEnemySquadCustomByRoster
      : setSquadCustomByRoster;
    const rosterKey = curBaseRoster.id;
    setter((prevAll) => {
      const curRosterCfg = prevAll[rosterKey] ?? {};
      const curOpCfg = curRosterCfg[templateId] ?? {};
      return {
        ...prevAll,
        [rosterKey]: {
          ...curRosterCfg,
          [templateId]: updater(curOpCfg),
        },
      };
    });
  };

  const toggleUniversalEquipment = (id: EquipmentId) => {
    const eqSetter = isEditingEnemy ? setEnemyEquipment : setPlayerEquipment;
    eqSetter((prev) => {
      if (prev.includes(id)) {
        sfx.playClick();
        return prev.filter((x) => x !== id);
      }
      if (curSpentFactionEp + prev.length + 1 > MAX_PERSONAL_EP) {
        return prev;
      }
      sfx.playClick();
      return [...prev, id];
    });
  };

  const handleShelfToggleFactionGear = (gearId: string) => {
    const item = getPersonalWargearById(gearId);
    if (!item) return;

    const currentCarriers = curCarrierMap[gearId] ?? [];
    if (currentCarriers.length > 0) {
      const targetOp = currentCarriers[currentCarriers.length - 1];
      sfx.playClick();
      updateOperativeCustom(targetOp.templateId, (prev) => ({
        ...prev,
        personalGearIds: (prev.personalGearIds ?? []).filter((id) => id !== gearId),
      }));
      return;
    }

    if (curTotalEp + item.epCost > MAX_PERSONAL_EP) return;

    const targetOp = curBaseRoster.operatives.find((origOp, idx) => {
      const custOp = curCustomRoster.operatives[idx] || origOp;
      const curGear = curSquadCustom[origOp.templateId]?.personalGearIds ?? [];
      if (curGear.length >= 2 || curGear.includes(gearId)) return false;
      const pool = getAvailablePersonalWargearForOperative(
        curBaseRoster.factionId,
        origOp,
        custOp.weapons
      );
      return pool.some((p) => p.id === gearId);
    });

    if (!targetOp) return;
    sfx.playClick();
    updateOperativeCustom(targetOp.templateId, (prev) => ({
      ...prev,
      personalGearIds: [...(prev.personalGearIds ?? []), gearId],
    }));
  };

  const handleSelectWeaponOption = (templateId: string, optionId: string) => {
    sfx.playClick();
    const origOp = curBaseRoster.operatives.find(
      (o) => o.templateId === templateId
    );
    if (!origOp) return;
    const opts = getOperativeWeaponOptions(origOp);
    const chosen = opts.find((o) => o.id === optionId) ?? opts[0];
    const hasRangedNow = chosen.weapons.some((w) => w.type === 'ranged');

    updateOperativeCustom(templateId, (prev) => ({
      ...prev,
      weaponOptionId: optionId,
      personalGearIds: (prev.personalGearIds ?? []).filter((gid) => {
        const g = getPersonalWargearById(gid);
        return !(g?.requiresRanged && !hasRangedNow);
      }),
    }));
  };

  const handleTogglePersonalGear = (templateId: string, gearId: string) => {
    const item = getPersonalWargearById(gearId);
    if (!item) return;
    const curIds = curSquadCustom[templateId]?.personalGearIds ?? [];
    const alreadyEquipped = curIds.includes(gearId);

    if (alreadyEquipped) {
      sfx.playClick();
      updateOperativeCustom(templateId, (prev) => ({
        ...prev,
        personalGearIds: (prev.personalGearIds ?? []).filter((id) => id !== gearId),
      }));
      return;
    }

    if (curTotalEp + item.epCost > MAX_PERSONAL_EP || curIds.length >= 2) {
      return;
    }

    sfx.playClick();
    updateOperativeCustom(templateId, (prev) => ({
      ...prev,
      personalGearIds: [...(prev.personalGearIds ?? []), gearId],
    }));
  };

  const handleSetInitialOrder = (templateId: string, order: OrderState) => {
    sfx.playClick();
    updateOperativeCustom(templateId, (prev) => ({
      ...prev,
      initialOrder: order,
    }));
  };

  const handleClearAllEquipment = () => {
    sfx.playClick();
    if (isEditingEnemy) {
      setEnemyEquipment([]);
      setEnemySquadCustomByRoster((prev) => ({
        ...prev,
        [curBaseRoster.id]: {},
      }));
    } else {
      setPlayerEquipment([]);
      setSquadCustomByRoster((prev) => ({
        ...prev,
        [curBaseRoster.id]: {},
      }));
    }
  };

  const handleRecommendFull4EpLoadout = () => {
    sfx.playStormOrBuff();
    const ops = curBaseRoster.operatives;
    const nextCfg: SquadCustomConfig = {};
    let recUniversal: EquipmentId[] = ['eq_smoke_grenade', 'eq_purity_talisman'];

    if (curBaseRoster.factionId === 'kommandos') {
      recUniversal = ['eq_smoke_grenade'];
      const breacha = ops.find((o) => o.templateId === 'ork_breacha') ?? ops[0];
      const rokkit = ops.find((o) => o.templateId === 'ork_rokkit') ?? ops[1];
      if (breacha) {
        nextCfg[breacha.templateId] = {
          personalGearIds: ['ork_dynamite'],
          initialOrder: 'conceal',
        };
      }
      if (rokkit) {
        nextCfg[rokkit.templateId] = {
          personalGearIds: ['ork_extra_choppa'],
          initialOrder: 'conceal',
        };
      }
    } else if (curBaseRoster.factionId === 'space_wolves') {
      recUniversal = ['eq_smoke_grenade', 'eq_purity_talisman'];
      if (ops[0]) {
        nextCfg[ops[0].templateId] = {
          personalGearIds: ['sw_wolfteeth_necklace'],
          initialOrder: 'conceal',
        };
      }
      if (ops[1]) {
        nextCfg[ops[1].templateId] = {
          personalGearIds: ['sw_purity_seal'],
          initialOrder: 'conceal',
        };
      }
    } else {
      recUniversal = ['eq_smoke_grenade', 'eq_purity_talisman'];
      let rem = 2;
      for (const op of ops) {
        if (rem <= 0) break;
        const pool = getAvailablePersonalWargearForOperative(
          curBaseRoster.factionId,
          op
        );
        const pick = pool.find((g) => g.epCost <= rem);
        if (pick) {
          nextCfg[op.templateId] = {
            personalGearIds: [pick.id],
            initialOrder: 'conceal',
          };
          rem -= pick.epCost;
        }
      }
    }

    if (isEditingEnemy) {
      setEnemyEquipment(recUniversal);
      setEnemySquadCustomByRoster((prev) => ({
        ...prev,
        [curBaseRoster.id]: nextCfg,
      }));
    } else {
      setPlayerEquipment(recUniversal);
      setSquadCustomByRoster((prev) => ({
        ...prev,
        [curBaseRoster.id]: nextCfg,
      }));
    }
  };

  const handleSelectPlayerRosterSafe = (rosterId: RosterVariantId) => {
    if (!isRosterUnlocked(profile, rosterId)) {
      jumpToArmory('recruit');
      setHubToast({
        tone: 'warn',
        text: '该杀戮小队尚未招募！可在军械库中先查看完整数据卡与团策，再用军功金币解锁。',
      });
      return;
    }
    sfx.playClick();
    setCampSelectedOpId(null);
    setSelectedRosterIdRaw(rosterId);
    const chosen = ALL_ROSTERS.find((r) => r.id === rosterId);
    if (chosen) {
      const validTac = TAC_OPS.find((t) =>
        chosen.archetypes.includes(t.archetype)
      );
      if (validTac) setSelectedTacOpId(validTac.id);
      if (mode !== 'pvp' && enemyRoster.factionId === chosen.factionId) {
        const alt = ALL_ROSTERS.find((r) => r.factionId !== chosen.factionId);
        if (alt) {
          setEnemyFactionId(alt.factionId);
          setEnemyRosterId(alt.id);
        }
      }
      const savedSpent = getTotalSpentPersonalEp(
        chosen,
        squadCustomByRoster[chosen.id] ?? {}
      );
      if (savedSpent + playerEquipment.length > MAX_PERSONAL_EP) {
        setPlayerEquipment((prev) =>
          prev.slice(0, Math.max(0, MAX_PERSONAL_EP - savedSpent))
        );
      }
    }
  };

  const handleCycleUnlockedOrPreviewRoster = (dir: -1 | 1) => {
    const pool = unlockedRosters.length > 0 ? unlockedRosters : ALL_ROSTERS;
    const curIdx = pool.findIndex((r) => r.id === selectedRosterId);
    const safeIdx = curIdx === -1 ? 0 : curIdx;
    const nextIdx = (safeIdx + dir + pool.length) % pool.length;
    const nextRoster = pool[nextIdx];
    if (nextRoster) {
      handleSelectPlayerRosterSafe(nextRoster.id);
    }
  };

  const handleSelectFactionGroup = (group: FactionGroup) => {
    sfx.playClick();
    const firstUnlocked =
      group.rosters.find((r) => isRosterUnlocked(profile, r.id)) ??
      group.rosters[0];

    if (isEditingEnemy) {
      setEnemyFactionId(group.id);
      setEnemyRosterId(firstUnlocked.id);
      const validTac = TAC_OPS.find((t) =>
        firstUnlocked.archetypes.includes(t.archetype)
      );
      if (validTac) setEnemyTacOpId(validTac.id);
      const savedSpent = getTotalSpentPersonalEp(
        firstUnlocked,
        enemySquadCustomByRoster[firstUnlocked.id] ?? {}
      );
      if (savedSpent + enemyEquipment.length > MAX_PERSONAL_EP) {
        setEnemyEquipment((prev) =>
          prev.slice(0, Math.max(0, MAX_PERSONAL_EP - savedSpent))
        );
      }
      return;
    }

    if (!isRosterUnlocked(profile, firstUnlocked.id)) {
      jumpToArmory('recruit');
      setHubToast({
        tone: 'warn',
        text: `【${group.name}】尚未解锁，已为你跳转军械库预览数据卡与招募！`,
      });
      return;
    }

    handleSelectPlayerRosterSafe(firstUnlocked.id);
  };

  // ==================== ONLINE PVP ROOM POLLING (100% platform.apiClient) ====================
  useEffect(() => {
    if (!roomHostCode) return;
    const interval = globalThis.setInterval(async () => {
      try {
        const res = await apiClient.getRoom(roomHostCode);
        if (res.ok && res.data?.room) {
          const room = res.data.room;
          if (room.gameState) {
            onStartBattleState({
              ...(room.gameState as unknown as GameState),
              mode: 'online_pvp',
              onlineRole: 'player',
              roomCode: roomHostCode,
              clockConfig: activeClockConfig,
              turnClockSeconds: activeClockConfig.stepSeconds,
            });
          } else if (room.status === 'playing' && room.guestMeta) {
            const gMeta = room.guestMeta as {
              rosterId?: string;
              tacOpId?: string;
              primaryOp?: PrimaryOpChoice;
              equipment?: EquipmentId[];
              squadCustom?: SquadCustomConfig;
            };
            const gRoster =
              ALL_ROSTERS.find((r) => r.id === gMeta.rosterId) || enemyRoster;
            const gTac =
              TAC_OPS.find((t) => t.id === gMeta.tacOpId) || activeEnemyTacOp;
            const kz = KILLZONES.find((k) => k.id === killzoneId) || KILLZONES[0];
            const crit = CRIT_OPS.find((c) => c.id === critOpId) || CRIT_OPS[0];

            const syncedState: GameState = {
              ...createInitialGameState({
                mode: 'online_pvp',
                onlineRole: 'player',
                roomCode: roomHostCode,
                aiDifficulty,
                coachMode,
                playerRoster: basePlayerRoster,
                enemyRoster: gRoster,
                killzone: kz,
                critOp: crit,
                playerTacOp: activeTacOp,
                enemyTacOp: gTac,
                playerPrimaryOp: primaryOp,
                enemyPrimaryOp: gMeta.primaryOp || 'crit',
                playerEquipment,
                enemyEquipment: gMeta.equipment || [
                  'eq_frag_pack',
                  'eq_climbing_rope',
                ],
                playerSquadCustom: activeSquadCustom,
                enemySquadCustom: gMeta.squadCustom,
                clockConfig: activeClockConfig,
              }),
              cosmetics: buildMatchCosmeticsFromProfile(
                profile,
                basePlayerRoster.factionId
              ),
              turnClockSeconds: activeClockConfig.stepSeconds,
            };

            await apiClient.pushRoomState(
              roomHostCode,
              syncedState as unknown as Record<string, unknown>
            );

            onStartBattleState(syncedState);
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 900);
    return () => globalThis.clearInterval(interval);
  }, [
    roomHostCode,
    aiDifficulty,
    coachMode,
    basePlayerRoster,
    activeSquadCustom,
    enemyRoster,
    killzoneId,
    critOpId,
    activeTacOp,
    activeEnemyTacOp,
    primaryOp,
    playerEquipment,
    activeClockConfig,
    profile,
    onStartBattleState,
  ]);

  const handleCreateRoom = async () => {
    sfx.playClick();
    setRoomStatusMsg('正在创建战术对弈房间...');
    const res = await apiClient.createRoom({
      rosterId: basePlayerRoster.id,
      killzoneId,
      critOpId,
      commanderName: profile.nickname,
    });
    if (res.ok && res.data?.room?.code) {
      const code = res.data.room.code;
      setRoomHostCode(code);
      platformShare.publishRoomShareMeta({
        roomCode: code,
        title: `${profile.nickname} 邀请你加入《杀戮小队》房间 ${code} 对弈！`,
      });
      setRoomStatusMsg(
        `约战房间已开启！4 位房间号【${code}】，点击下方按钮复制链接或转发微信好友加入。`
      );
    } else {
      setRoomStatusMsg(
        res.offline
          ? '当前处于离线单页环境，无法创建联机房；推荐使用「同屏双人盲选」或「快速开战」！'
          : res.error || '创建房间失败，请稍后重试。'
      );
    }
  };

  const handleShareRoomCode = async () => {
    if (!roomHostCode) return;
    sfx.playClick();
    const res = await platformShare.copyOrShareRoomInvite(roomHostCode);
    setRoomStatusMsg(res.message);
  };

  const handleJoinRoom = async () => {
    sfx.playClick();
    const clean = joinCodeInput.trim();
    if (!/^\d{4}$/.test(clean)) {
      setRoomStatusMsg('请输入有效的 4 位数字房间号！');
      return;
    }
    setRoomStatusMsg(`正在连接房间 ${clean}...`);
    const joinRes = await apiClient.joinRoom(clean, {
      rosterId: basePlayerRoster.id,
      tacOpId: activeTacOp.id,
      primaryOp,
      equipment: playerEquipment,
      squadCustom: activeSquadCustom,
      commanderName: profile.nickname,
    });
    if (!joinRes.ok) {
      setRoomStatusMsg(
        joinRes.offline
          ? '当前离线环境暂不支持在线房间，请使用同屏双人或快速开战！'
          : joinRes.error || '房间不存在或已关闭'
      );
      return;
    }
    setRoomStatusMsg('已入座！正在等待房主同步杀戮区棋盘...');
    let tries = 0;
    const waitTimer = globalThis.setInterval(async () => {
      tries += 1;
      const poll = await apiClient.getRoom(clean);
      if (poll.ok && poll.data?.room?.gameState) {
        globalThis.clearInterval(waitTimer);
        const role: TeamSide = 'enemy';
        onStartBattleState({
          ...(poll.data.room.gameState as unknown as GameState),
          mode: 'online_pvp',
          onlineRole: role,
          roomCode: clean,
          clockConfig: activeClockConfig,
          turnClockSeconds: activeClockConfig.stepSeconds,
        });
      } else if (tries > 20) {
        globalThis.clearInterval(waitTimer);
        setRoomStatusMsg('连接超时，请确认房主页面仍处于开启状态。');
      }
    }, 600);
  };

  // ==================== QUICK PLAY & ADVANCED LAUNCH ====================
  const handleQuickPlay = () => {
    sfx.playStormOrBuff();
    const quickState = buildQuickPlayBattleState(profile, {
      rosterId: selectedRosterId,
      aiDifficulty,
      isRankedMatch,
      coachMode,
      mode: 'pve',
    });

    const dismissed =
      profile.tutorialSkippedByVeteran ||
      platformStorage.getItem(TUTORIAL_DISMISSED_STORAGE_KEY) === '1';

    onStartBattleState({
      ...quickState,
      tutorial:
        coachMode && !dismissed
          ? { active: true, step: 1, completedSteps: [] }
          : undefined,
    });
  };

  const handleClaimDailyChest = (tier: 1 | 2 | 3) => {
    const res = claimDailyChestTier(profile, tier);
    if (!res.ok) {
      sfx.playClick();
      setHubToast({ tone: 'warn', text: res.error || '暂未达成领取条件' });
      return;
    }
    sfx.playStormOrBuff();
    commitProfileUpdate(res.profile);
    const chestDef = dailyChests.find((c) => c.tier === tier);
    setHubToast({
      tone: 'ok',
      text: `🎁 开启【${chestDef?.name ?? `第${tier}胜战备箱`}】：获得 +${res.goldGained} 🪙、+${res.xpGained} XP${
        res.levelsGained > 0 ? `，指挥官晋升 Lv.${res.profile.level}！` : '！'
      }`,
    });
  };

  const handleAdvancedLaunch = () => {
    sfx.playStormOrBuff();

    // Enforce unlocked roster safety for player
    const safePlayerRosterId = resolveSelectablePlayerRosterId(
      profile,
      basePlayerRoster.id
    );
    const safePlayerRoster =
      ALL_ROSTERS.find((r) => r.id === safePlayerRosterId) || ALL_ROSTERS[0];

    const dismissed =
      profile.tutorialSkippedByVeteran ||
      platformStorage.getItem(TUTORIAL_DISMISSED_STORAGE_KEY) === '1';
    const autoSpotlightFirstRun = mode === 'pve' && coachMode && !dismissed;

    const finalKillzoneId = (() => {
      if (mapRollVal === undefined && !manualMissionPick) {
        const rolled = resolveKillzoneFromD6(rollD6());
        if (rolled === 'armageddon') {
          return ARMAGEDDON_MAP_IDS[
            Math.floor(Math.random() * ARMAGEDDON_MAP_IDS.length)
          ];
        }
        return rolled;
      }
      return killzoneId;
    })();
    const finalCritOpId =
      critRollVal === undefined && !manualMissionPick
        ? resolveCritOpFromD6(rollD6())
        : critOpId;

    const kz = KILLZONES.find((k) => k.id === finalKillzoneId) || KILLZONES[0];
    const crit = CRIT_OPS.find((c) => c.id === finalCritOpId) || CRIT_OPS[0];

    const initialState: GameState = {
      ...createInitialGameState({
        mode,
        aiDifficulty,
        coachMode,
        isTutorial: autoSpotlightFirstRun,
        playerRoster: safePlayerRoster,
        enemyRoster,
        killzone: kz,
        critOp: crit,
        playerTacOp: activeTacOp,
        enemyTacOp: activeEnemyTacOp,
        playerPrimaryOp: primaryOp,
        enemyPrimaryOp: mode === 'pvp' ? enemyPrimaryOp : 'crit',
        playerEquipment,
        enemyEquipment:
          mode === 'pvp'
            ? enemyEquipment
            : ['eq_frag_pack', 'eq_climbing_rope'],
        playerSquadCustom: activeSquadCustom,
        enemySquadCustom:
          mode === 'pvp' ? activeEnemySquadCustom : undefined,
        playerSubOptionId: playerSubOptionByRoster[safePlayerRoster.id],
        enemySubOptionId:
          mode === 'pvp' ? enemySubOptionByRoster[enemyRoster.id] : undefined,
        clockConfig: activeClockConfig,
      }),
      isRankedMatch: mode === 'pve' && isRankedMatch,
      turnClockSeconds: activeClockConfig.stepSeconds,
      cosmetics: buildMatchCosmeticsFromProfile(
        profile,
        safePlayerRoster.factionId
      ),
    };
    onStartBattleState(initialState);
  };

  const handleResetTutorial = () => {
    platformStorage.removeItem(TUTORIAL_DISMISSED_STORAGE_KEY);
    commitProfileUpdate({
      ...profile,
      tutorialSkippedByVeteran: false,
      updatedAt: Date.now(),
    });
    setHubToast({
      tone: 'ok',
      text: '🎓 已重置新手聚光灯引导，下次标准对局或进入训练营时将重新为你提示步骤！',
    });
  };

  // Next recommended puzzle or bootcamp for Quick-Entry card
  const nextBootcampStage =
    BOOTCAMP_STAGES.find(
      (s) => !profile.bootcampCompletedStages.includes(s.id)
    ) ?? BOOTCAMP_STAGES[0];
  const nextPuzzle =
    ENDGAME_PUZZLES.find(
      (p) => !profile.clearedPuzzles.includes(p.meta.id)
    ) ?? ENDGAME_PUZZLES[0];
  const remainingBootcampGold = useMemo(
    () =>
      BOOTCAMP_STAGES.reduce(
        (sum, stage) =>
          profile.bootcampCompletedStages.includes(stage.id)
            ? sum
            : sum + stage.firstClearGold,
        0
      ),
    [profile.bootcampCompletedStages]
  );

  return (
    <div className="hub-outer-shell">
      {/* ==================== PERSISTENT TOP ACCOUNT BAR ==================== */}
      <TopAccountBar
        profile={profile}
        soundMuted={soundMuted}
        coachMode={coachMode}
        onToggleMute={() => {
          sfx.muted = !soundMuted;
          setSoundMuted(sfx.muted);
        }}
        onToggleCoachMode={() => setCoachMode((v) => !v)}
        onResetTutorial={handleResetTutorial}
        onOpenAuthModal={() => setShowAuthModal(true)}
        onJumpToShop={() => jumpToArmory('cosmetics')}
        onOpenLibrary={(tab) => openLibrary(tab)}
        onOpenCodex={() => setShowCodex(true)}
        onOpenLlmModal={() => setShowLlmModal(true)}
        onOpenCareerTab={() => switchHubTab('career')}
      />

      {/* ==================== LOCKED-VIEWPORT GAME CLIENT BODY ==================== */}
      <main
        className={`hub-main-body ${
          activeHubTab === 'battle' ? 'camp-stage-mode' : 'panel-scroll-mode'
        }`}
      >
        {hubToast && (
          <div
            className={`hub-notice-banner ${hubToast.tone} ${
              activeHubTab === 'battle' ? 'hub-notice-floating' : ''
            }`}
            role="status"
          >
            <span>{hubToast.text}</span>
            <button
              type="button"
              className="hub-notice-close"
              onClick={() => setHubToast(null)}
              aria-label="关闭通知"
            >
              ✕
            </button>
          </div>
        )}

        {/* ==================== TAB 1: LIVE 60FPS CAMP DIORAMA STAGE ==================== */}
        {activeHubTab === 'battle' && (
          <section className="hub-camp-stage" aria-label="营地全息沙盘大厅">
            {/* Full-Bleed 60fps Interactive Camp Sandtable */}
            <div className="hub-camp-canvas-layer">
              <CampDioramaCanvas
                roster={playerRoster}
                skinId={equippedPlayerSkinId}
                pedestalId={profile.equippedCosmetics.pedestalId}
                mapThemeId={profile.equippedCosmetics.mapThemeId}
                uiTheme={uiTheme}
                selectedTemplateId={campSelectedOpId}
                onSelectOperative={(tpl) => {
                  setCampSelectedOpId(tpl.templateId);
                  setInspectTarget({
                    template: tpl,
                    roster: playerRoster,
                    equipment: playerEquipment,
                  });
                }}
                onCycleRoster={handleCycleUnlockedOrPreviewRoster}
              />
            </div>

            {/* Peripheral Floating Game HUD (pointer-events: none wrapper leaves center 70% live!) */}
            <div className="hub-camp-hud-layer">
              {/* Top Floating Squad Header Pill + Compact Theme Switcher */}
              <div className="hub-camp-hud-top">
                <div className="hub-camp-squad-pill">
                  <button
                    id="hub-cycle-roster-prev"
                    type="button"
                    className="hub-camp-cycle-btn"
                    onClick={() => handleCycleUnlockedOrPreviewRoster(-1)}
                    aria-label="上一支杀戮小队"
                    title="切换到上一支已解锁小队"
                  >
                    ‹
                  </button>

                  <div className="hub-camp-squad-id">
                    <img
                      src={activeEmblemUrl}
                      alt={activeFactionGroup.name}
                      className="kt-chibi-img hub-camp-emblem"
                    />
                    <div className="hub-camp-squad-text">
                      <h2>{playerRoster.name}</h2>
                      <span>
                        {playerRoster.operatives.length}名特工 · 点击沙盘微缩查卡
                      </span>
                    </div>
                  </div>

                  <button
                    id="hub-cycle-roster-next"
                    type="button"
                    className="hub-camp-cycle-btn"
                    onClick={() => handleCycleUnlockedOrPreviewRoster(1)}
                    aria-label="下一支杀戮小队"
                    title="切换到下一支已解锁小队"
                  >
                    ›
                  </button>

                  <button
                    id="hub-hero-codex-btn"
                    type="button"
                    className="hub-camp-codex-chip"
                    onClick={() => openLibrary('factions', basePlayerRoster.id)}
                  >
                    📋 编队图鉴
                  </button>
                </div>

                <div className="hub-camp-theme-corner">
                  <UiThemeSwitcher compact />
                </div>
              </div>

              {/* Left Floating Game Action Nodes */}
              <div className="hub-camp-side-rail left">
                <button
                  id="toggle-daily-chest-btn"
                  type="button"
                  className={`hub-camp-action-node ${
                    showDailyChestPopover ? 'open' : ''
                  } ${hasClaimableDailyChest ? 'has-reward' : ''}`}
                  aria-label="每日三胜战备箱"
                  title="每日三胜战备箱（全领 +400🪙）"
                  onClick={() => {
                    sfx.playClick();
                    setShowFriendDrawer(false);
                    setAdvancedStep('closed');
                    setShowDailyChestPopover((v) => !v);
                  }}
                >
                  {hasClaimableDailyChest && (
                    <span className="hub-camp-node-pip" aria-hidden="true" />
                  )}
                  <span className="hub-camp-node-icon" aria-hidden="true">
                    🎁
                  </span>
                  <span className="hub-camp-node-label">战备箱</span>
                  <small className="hub-camp-node-sub">
                    {Math.min(3, profile.dailyWinCount)}/3
                  </small>
                </button>

                {remainingBootcampGold > 0 ? (
                  <button
                    id="lobby-quick-bootcamp-btn"
                    type="button"
                    className="hub-camp-action-node"
                    aria-label="快速进入新兵训练营"
                    title={`速进：${nextBootcampStage.title}（剩余 +${remainingBootcampGold}🪙）`}
                    onClick={() => {
                      sfx.playStormOrBuff();
                      const cosmetics = buildMatchCosmeticsFromProfile(
                        profile,
                        'space_wolves'
                      );
                      onStartBattleState(
                        buildBootcampStageState(nextBootcampStage.id, cosmetics)
                      );
                    }}
                  >
                    <span className="hub-camp-node-icon" aria-hidden="true">
                      🎓
                    </span>
                    <span className="hub-camp-node-label">新兵营</span>
                    <small className="hub-camp-node-sub gold">
                      +{remainingBootcampGold}🪙
                    </small>
                  </button>
                ) : (
                  <button
                    id="lobby-quick-puzzle-btn"
                    type="button"
                    className="hub-camp-action-node"
                    aria-label="快速挑战战术残局"
                    title={`挑战：${nextPuzzle.meta.title}`}
                    onClick={() => {
                      sfx.playStormOrBuff();
                      const pState = nextPuzzle.buildState();
                      onStartBattleState({
                        ...pState,
                        cosmetics: buildMatchCosmeticsFromProfile(
                          profile,
                          pState.player.roster.factionId
                        ),
                        clockConfig: CLOCK_PRESETS.unlimited,
                        turnClockSeconds: 0,
                      });
                    }}
                  >
                    <span className="hub-camp-node-icon" aria-hidden="true">
                      ♟️
                    </span>
                    <span className="hub-camp-node-label">残局</span>
                    <small className="hub-camp-node-sub">
                      {profile.clearedPuzzles.length}/{ENDGAME_PUZZLES.length}
                    </small>
                  </button>
                )}
              </div>

              {/* Right Floating Game Action Nodes */}
              <div className="hub-camp-side-rail right">
                <button
                  id="toggle-advanced-kt3e-btn"
                  type="button"
                  className={`hub-camp-action-node ${
                    advancedStep !== 'closed' ? 'open' : ''
                  }`}
                  aria-label="进阶配装与战术整备"
                  title="进阶配装与战术整备（单兵武备、4EP军备、双D6抽签与棋钟）"
                  onClick={() => {
                    sfx.playClick();
                    setMode('pve');
                    setShowDailyChestPopover(false);
                    setShowFriendDrawer(false);
                    setAdvancedStep((prev) =>
                      prev === 'closed' ? 'squad' : 'closed'
                    );
                  }}
                >
                  <span className="hub-camp-node-icon" aria-hidden="true">
                    🔧
                  </span>
                  <span className="hub-camp-node-label">配装</span>
                  <small className="hub-camp-node-sub">
                    {totalSquadEp}/{MAX_PERSONAL_EP}EP
                  </small>
                </button>

                <button
                  id="toggle-friend-pvp-btn"
                  type="button"
                  className={`hub-camp-action-node ${
                    showFriendDrawer ? 'open' : ''
                  }`}
                  aria-label="同屏双人与房号约战"
                  title="同屏双人盲选 / 4 位房号联机约战"
                  onClick={() => {
                    sfx.playClick();
                    setShowDailyChestPopover(false);
                    setAdvancedStep('closed');
                    setShowFriendDrawer((v) => !v);
                  }}
                >
                  <span className="hub-camp-node-icon" aria-hidden="true">
                    👥
                  </span>
                  <span className="hub-camp-node-label">约战</span>
                  <small className="hub-camp-node-sub">双人/房号</small>
                </button>
              </div>

              {/* Bottom Floating Game Launch Console */}
              <div className="hub-camp-hud-bottom">
                {/* Sleek Swipeable Squad Crest Switcher */}
                <div
                  className="hub-squad-switcher-bar hub-camp-squad-bar"
                  role="listbox"
                  aria-label="快速切换杀戮小队"
                >
                  {ALL_ROSTERS.map((r) => {
                    const unlocked = isRosterUnlocked(profile, r.id);
                    const active = r.id === selectedRosterId;
                    const shortLabel = r.name.replace('太空野狼 · ', '野狼·');
                    return (
                      <button
                        key={r.id}
                        id={`hub-quick-roster-${r.id}`}
                        type="button"
                        className={`hub-squad-pill ${active ? 'active' : ''} ${
                          unlocked ? '' : 'locked'
                        }`}
                        onClick={() => handleSelectPlayerRosterSafe(r.id)}
                        title={
                          unlocked
                            ? `出战：${r.name}`
                            : `${r.name}（未解锁，点击前往军械库招募）`
                        }
                      >
                        <span>{unlocked ? r.badgeIcon : '🔒'}</span>
                        <span>{shortLabel}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Mode Capsule + Iconic Launch Core */}
                <div className="hub-camp-launch-console">
                  <div className="hub-camp-mode-capsule">
                    <div className="hub-segmented" role="group" aria-label="对战模式">
                      <button
                        id="hub-mode-ranked-btn"
                        type="button"
                        className={`hub-seg-btn ${isRankedMatch ? 'active' : ''}`}
                        onClick={() => {
                          sfx.playClick();
                          setMode('pve');
                          setIsRankedMatch(true);
                        }}
                      >
                        🏆 排位
                      </button>
                      <button
                        id="hub-mode-casual-btn"
                        type="button"
                        className={`hub-seg-btn ${!isRankedMatch ? 'active' : ''}`}
                        onClick={() => {
                          sfx.playClick();
                          setMode('pve');
                          setIsRankedMatch(false);
                        }}
                      >
                        🎯 休闲
                      </button>
                    </div>

                    <div className="hub-segmented" role="group" aria-label="AI 难度">
                      <button
                        id="hub-ai-recruit-btn"
                        type="button"
                        className={`hub-seg-btn ${
                          aiDifficulty === 'recruit' ? 'active' : ''
                        }`}
                        onClick={() => {
                          sfx.playClick();
                          setAiDifficulty('recruit');
                        }}
                      >
                        新兵AI
                      </button>
                      <button
                        id="hub-ai-veteran-btn"
                        type="button"
                        className={`hub-seg-btn ${
                          aiDifficulty === 'veteran' ? 'active' : ''
                        }`}
                        onClick={() => {
                          sfx.playClick();
                          setAiDifficulty('veteran');
                        }}
                      >
                        老兵AI
                      </button>
                    </div>
                  </div>

                  <button
                    id="hub-quick-play-btn"
                    type="button"
                    className="hub-quickplay-cta hub-camp-launch-core"
                    onClick={handleQuickPlay}
                  >
                    <strong>⚡ 快速开战</strong>
                    <small>
                      4EP自动配装 · {KILLZONES.length}图随机 ·{' '}
                      {isRankedMatch ? rankInfo.danLabel : '休闲'} ·{' '}
                      {aiDifficulty === 'veteran' ? '老兵AI' : '新兵AI'}
                    </small>
                  </button>
                </div>
              </div>
            </div>

            {/* ==================== FLOATING CAMP OVERLAY 1: DAILY 3-WIN SUPPLY CRATE ==================== */}
            {showDailyChestPopover && (
              <div
                className="hub-camp-overlay-scrim"
                onClick={() => setShowDailyChestPopover(false)}
              >
                <section
                  id="daily-chest-popover"
                  className="hub-daily-chest-card hub-camp-popover-card"
                  aria-label="每日三胜战备箱"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="hub-chest-head">
                    <h3>
                      🎁 每日三胜战备箱 · 今日{' '}
                      <strong>{Math.min(3, profile.dailyWinCount)}/3</strong>
                    </h3>
                    <div className="hub-chest-head-right">
                      <span className="hub-progress-badge">全领 +400🪙</span>
                      <button
                        type="button"
                        className="hub-notice-close"
                        onClick={() => setShowDailyChestPopover(false)}
                        aria-label="关闭战备箱面板"
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  <div className="hub-chest-grid">
                    {dailyChests.map((chest) => (
                      <button
                        key={chest.tier}
                        id={`daily-chest-tier-${chest.tier}`}
                        type="button"
                        className={`hub-chest-node ${chest.state}`}
                        onClick={() => handleClaimDailyChest(chest.tier)}
                        title={`${chest.winsRequired}胜 · ${chest.name}（+${chest.goldReward}🪙 +${chest.xpReward}XP）`}
                      >
                        <span className="hub-chest-icon">{chest.icon}</span>
                        <div className="hub-chest-copy">
                          <strong>{chest.winsRequired}胜</strong>
                          <small>+{chest.goldReward}🪙</small>
                        </div>
                        <span className="hub-chest-state-tag">
                          {chest.state === 'claimable'
                            ? '领取'
                            : chest.state === 'claimed'
                            ? '已领'
                            : `${Math.min(profile.dailyWinCount, chest.winsRequired)}/${chest.winsRequired}`}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* ==================== FLOATING CAMP OVERLAY 2: FRIEND 2P / ROOM DUEL ==================== */}
            {showFriendDrawer && (
              <div
                className="hub-camp-overlay-scrim"
                onClick={() => setShowFriendDrawer(false)}
              >
                <section
                  id="friend-pvp-drawer"
                  className="hub-friend-drawer hub-camp-popover-card"
                  aria-label="好友同屏与房号约战"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="hub-friend-drawer-head">
                    <strong>🤝 好友对弈 · 同屏盲选 / 4 位房号联机</strong>
                    <button
                      type="button"
                      className="hub-notice-close"
                      onClick={() => setShowFriendDrawer(false)}
                      aria-label="收起好友对弈"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="hub-friend-actions">
                    <button
                      id="lobby-hotseat-pvp-btn"
                      type="button"
                      className="hub-btn-brass"
                      onClick={() => {
                        sfx.playClick();
                        setShowFriendDrawer(false);
                        setMode('pvp');
                        setIsRankedMatch(false);
                        setMobileStep1Tab('team');
                        setAdvancedStep('squad');
                      }}
                    >
                      ⚔️ 同屏双人盲选
                    </button>

                    <button
                      id="lobby-room-pvp-btn"
                      type="button"
                      className="hub-btn-slate"
                      onClick={() => {
                        sfx.playClick();
                        setMode('online_pvp');
                        setShowInlineRoomBox((v) => !v);
                      }}
                    >
                      🏠 {showInlineRoomBox ? '收起房号联机' : '4 位房号联机'}
                    </button>
                  </div>

                  {showInlineRoomBox && (
                    <div className="hub-room-inline-box">
                      <div className="hub-room-inline-row">
                        <button
                          id="create-room-btn"
                          type="button"
                          className="hub-btn-gold"
                          onClick={handleCreateRoom}
                        >
                          🏠 创建约战房
                        </button>
                        {roomHostCode && (
                          <>
                            <span className="hub-room-code-pill">
                              房号 {roomHostCode}
                            </span>
                            <button
                              id="share-room-invite-btn"
                              type="button"
                              className="hub-btn-wechat"
                              onClick={handleShareRoomCode}
                            >
                              📤 复制 / 微信邀战
                            </button>
                          </>
                        )}
                      </div>

                      <div className="hub-room-inline-row">
                        <input
                          id="join-room-input"
                          type="text"
                          maxLength={4}
                          placeholder="输入 4 位房间号"
                          value={joinCodeInput}
                          onChange={(e) => setJoinCodeInput(e.target.value)}
                          className="hub-text-input"
                        />
                        <button
                          id="join-room-btn"
                          type="button"
                          className="hub-btn-brass"
                          onClick={handleJoinRoom}
                        >
                          🔗 入座对战
                        </button>
                      </div>

                      {roomStatusMsg && (
                        <div className="hub-room-status-text">{roomStatusMsg}</div>
                      )}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* ==================== FLOATING CAMP OVERLAY 3: FULL KT3E 2-STEP CONFIGURATOR ==================== */}
            {advancedStep !== 'closed' && (
              <div
                className="hub-camp-overlay-scrim hub-camp-overlay-sheet"
                onClick={() => setAdvancedStep('closed')}
              >
                <section
                  id="advanced-kt3e-drawer"
                  className="hub-advanced-drawer hub-camp-advanced-modal"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="hub-advanced-drawer-head">
                    <strong>
                      🔧 KT3E 进阶配装与战术整备 ·{' '}
                      {mode === 'pvp'
                        ? advancedStep === 'squad'
                          ? '🔵 1P 蓝方私密配置'
                          : advancedStep === 'pvp_handover'
                          ? '📱 设备防窥交接'
                          : advancedStep === 'pvp_p2'
                          ? '🔴 2P 红方私密配置'
                          : '🎲 双方亮阵 & Roll 地图任务'
                        : advancedStep === 'squad'
                        ? '第 1 / 2 步：选队、单兵武备圣物与 4 EP 军备'
                        : '第 2 / 2 步：双 D6 战区抽签、机密战术卡与三段棋钟'}
                    </strong>

                    <div className="hub-friend-actions">
                      {mode !== 'pvp' && (
                        <>
                          <button
                            type="button"
                            className={
                              advancedStep === 'squad'
                                ? 'hub-btn-brass'
                                : 'hub-btn-subtle'
                            }
                            onClick={() => {
                              sfx.playClick();
                              setAdvancedStep('squad');
                            }}
                          >
                            ① 队员武备与 4EP ({totalSquadEp}/{MAX_PERSONAL_EP})
                          </button>
                          <button
                            type="button"
                            className={
                              advancedStep === 'mission'
                                ? 'hub-btn-brass'
                                : 'hub-btn-subtle'
                            }
                            onClick={() => {
                              sfx.playClick();
                              setAdvancedStep('mission');
                            }}
                          >
                            ② 双 D6 抽签与棋钟
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="hub-btn-subtle"
                        onClick={() => {
                          sfx.playClick();
                          setAdvancedStep('closed');
                        }}
                      >
                        收起 ✕
                      </button>
                    </div>
                  </div>

                  <div className="hub-advanced-drawer-scroll">

                {/* ADVANCED STEP 1 & PVP STEP 2 */}
                {(advancedStep === 'squad' || advancedStep === 'pvp_p2') && (
                  <>
                    {mode === 'pvp' && (
                      <div
                        id={
                          isEditingEnemy
                            ? 'pvp-red-privacy-banner'
                            : 'pvp-blue-privacy-banner'
                        }
                        className={`pvp-privacy-banner ${
                          isEditingEnemy ? 'red' : 'blue'
                        }`}
                      >
                        <div className="pvp-pb-main">
                          <span className="pvp-pb-badge">
                            {isEditingEnemy
                              ? '🔴 第 2 / 3 步 · 2P 红方私密配置'
                              : '🔵 第 1 / 3 步 · 1P 蓝方私密配置'}
                          </span>
                          <strong>
                            {isEditingEnemy
                              ? '1P 蓝方配置已封存 🔒 请 2P 红方独立完成【选队 · 4EP配装 · 机密暗牌 · 押注】，下一步同时揭晓双方阵容！'
                              : '请勿让 2P 红方看屏 👀 请 1P 蓝方独立完成【选队 · 4EP配装 · 机密暗牌 · 押注】，锁定后递交设备！'}
                          </strong>
                        </div>
                      </div>
                    )}

                    <div className="setup-mobile-tabs">
                      <button
                        type="button"
                        className={`mob-tab-btn ${
                          mobileStep1Tab === 'team' ? 'active' : ''
                        }`}
                        onClick={() => setMobileStep1Tab('team')}
                      >
                        1. 选择{isEditingEnemy ? '2P红方' : mode === 'pvp' ? '1P蓝方' : ''}小队 ({curCustomRoster.badgeIcon})
                      </button>
                      <button
                        type="button"
                        className={`mob-tab-btn ${
                          mobileStep1Tab === 'loadout' ? 'active' : ''
                        }`}
                        onClick={() => setMobileStep1Tab('loadout')}
                      >
                        2. 队员配装 ({curTotalEp}/{MAX_PERSONAL_EP}EP)
                      </button>
                    </div>

                    <div className="setup-columns step1-lr-grid">
                      {/* LEFT: Faction / Roster Picker */}
                      <section
                        className={`setup-col ${
                          mobileStep1Tab === 'team' ? 'mob-show' : 'mob-hide'
                        }`}
                      >
                        <div className="col-section-banner">
                          <span>
                            ① 选择{isEditingEnemy ? ' 2P 红方' : mode === 'pvp' ? ' 1P 蓝方' : ''}杀戮小队（已解锁 {profile.unlockedRosterIds.length}/{ALL_ROSTERS.length}）
                          </span>
                        </div>

                        <div className="faction-card-stack">
                          {FACTION_GROUPS.map((group) => {
                            const isSelected = curFactionId === group.id;
                            const hasUnlockedRoster = group.rosters.some((r) =>
                              isRosterUnlocked(profile, r.id)
                            );
                            const activeGroupRoster = isSelected
                              ? curCustomRoster
                              : group.rosters[0];
                            const repOperative = activeGroupRoster.operatives[0];
                            const emblemUrl = getFactionEmblemDataUrl(
                              group.emblemType,
                              group.bannerColor
                            );
                            const heroSpriteUrl = getFactionHeroDataUrl(
                              group.id,
                              repOperative
                            );

                            return (
                              <div
                                key={group.id}
                                id={`faction-card-${group.id}`}
                                className={`kt-faction-card ${
                                  isSelected ? 'selected' : ''
                                }`}
                                onClick={() => handleSelectFactionGroup(group)}
                              >
                                <div
                                  className={`faction-card-check-box ${
                                    isSelected ? 'checked' : ''
                                  }`}
                                >
                                  {isSelected
                                    ? '✓'
                                    : !isEditingEnemy && !hasUnlockedRoster
                                    ? '🔒'
                                    : ''}
                                </div>

                                <div className="faction-card-main">
                                  <img
                                    src={emblemUrl}
                                    alt={group.name}
                                    className="kt-chibi-img faction-emblem-img"
                                  />
                                  <div className="faction-card-info">
                                    <div className="faction-card-name-row">
                                      <h3>{group.name}</h3>
                                      <span className="faction-en-sub">
                                        {!isEditingEnemy && !hasUnlockedRoster
                                          ? '🔒 去军械库解锁'
                                          : group.nameEn}
                                      </span>
                                    </div>
                                    <p className="faction-card-tagline">
                                      {group.tagline}
                                    </p>

                                    {group.rosters.length > 1 && isSelected && (
                                      <div
                                        className="roster-variant-switcher"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {group.rosters.map((r) => {
                                          const rUnlocked =
                                            isEditingEnemy ||
                                            isRosterUnlocked(profile, r.id);
                                          return (
                                            <button
                                              key={r.id}
                                              id={`roster-variant-${r.id}`}
                                              type="button"
                                              className={`variant-pill-btn ${
                                                curRosterId === r.id ? 'active' : ''
                                              }`}
                                              onClick={() => {
                                                if (!rUnlocked) {
                                                  jumpToArmory('recruit');
                                                  return;
                                                }
                                                sfx.playClick();
                                                const vt = TAC_OPS.find((t) =>
                                                  r.archetypes.includes(t.archetype)
                                                );
                                                if (isEditingEnemy) {
                                                  setEnemyRosterId(r.id);
                                                  if (vt) setEnemyTacOpId(vt.id);
                                                } else {
                                                  setSelectedRosterIdRaw(r.id);
                                                  if (vt) setSelectedTacOpId(vt.id);
                                                }
                                              }}
                                            >
                                              {rUnlocked ? r.badgeIcon : '🔒'}{' '}
                                              {r.id === 'sw_wolf_scouts'
                                                ? '狼群侦察兵 (元素风暴)'
                                                : '动力甲猎杀群 (雷锤狼爪)'}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>

                                  <img
                                    src={heroSpriteUrl}
                                    alt={repOperative.name}
                                    className="kt-chibi-img faction-hero-sprite"
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="setup-rule-callout" style={{ marginTop: 10 }}>
                          <div className="callout-head">
                            <strong>
                              {curCustomRoster.badgeIcon} {curCustomRoster.name} · 阵营核心规则
                            </strong>
                          </div>
                          <p>{curCustomRoster.factionRuleDesc}</p>
                          <div className="kt-coach-note">
                            📖 {curCustomRoster.tabletopIntro}
                          </div>
                          {curCustomRoster.subOptions &&
                            curCustomRoster.subOptions.length > 0 && (
                              <div className="sub-options-block" style={{ marginTop: 8 }}>
                                <div className="sub-options-title">
                                  ⚙️ 开局{curCustomRoster.subOptionsTitle || '阵营教条'}
                                </div>
                                <div className="sub-options-grid">
                                  {curCustomRoster.subOptions.map((opt) => {
                                    const mapRef = isEditingEnemy
                                      ? enemySubOptionByRoster
                                      : playerSubOptionByRoster;
                                    const chosenId =
                                      mapRef[curCustomRoster.id] ??
                                      curCustomRoster.subOptions?.[0]?.id;
                                    const active = chosenId === opt.id;
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        className={`sub-opt-btn ${
                                          active ? 'active' : ''
                                        }`}
                                        onClick={() => {
                                          sfx.playClick();
                                          if (isEditingEnemy) {
                                            setEnemySubOptionByRoster((prev) => ({
                                              ...prev,
                                              [curCustomRoster.id]: opt.id,
                                            }));
                                          } else {
                                            setPlayerSubOptionByRoster((prev) => ({
                                              ...prev,
                                              [curCustomRoster.id]: opt.id,
                                            }));
                                          }
                                        }}
                                      >
                                        <div className="sub-opt-name">
                                          {active ? '✅ ' : ''}
                                          {opt.name}
                                        </div>
                                        <div className="sub-opt-desc">
                                          {opt.description}
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                        </div>
                      </section>

                      {/* RIGHT: Per-Operative Weapons, Relics, Stances & 4 EP Gear */}
                      <section
                        className={`setup-col ${
                          mobileStep1Tab === 'loadout' ? 'mob-show' : 'mob-hide'
                        }`}
                      >
                        <div className="col-section-banner">
                          <span>
                            ② 单兵武备圣物与 4 EP 军备池（{curTotalEp}/{MAX_PERSONAL_EP} EP）
                          </span>
                        </div>

                        <div
                          id="squad-loadout-customizer"
                          className="setup-config-card squad-customizer-card"
                          style={{ marginTop: 0 }}
                        >
                          <div className="customizer-top-bar">
                            <div>
                              <div className="customizer-title">
                                👥 队员配置（{curCustomRoster.operatives.length} 名特工）
                              </div>
                              <div className="customizer-sub">
                                调整单兵主副武器、挂载阵营专属圣物装备（狼牙项链/纯洁印记等）与开局 ▼隐蔽 / ▲交战姿态
                              </div>
                            </div>

                            <div className="customizer-actions">
                              <div className="ep-pips-pill">
                                <span className="ep-dots-row">
                                  {Array.from({ length: MAX_PERSONAL_EP }).map(
                                    (_, i) => (
                                      <i
                                        key={i}
                                        className={`ep-pip-dot ${
                                          i < curTotalEp ? 'used' : ''
                                        }`}
                                      />
                                    )
                                  )}
                                </span>
                                <strong>
                                  军备 {curTotalEp}/{MAX_PERSONAL_EP} EP
                                </strong>
                              </div>
                              <button
                                id="recommend-gear-btn"
                                type="button"
                                className="mini-pill active"
                                onClick={handleRecommendFull4EpLoadout}
                              >
                                ⚡ 一键满配 (4EP)
                              </button>
                              <button
                                id="clear-gear-btn"
                                type="button"
                                className="mini-pill"
                                onClick={handleClearAllEquipment}
                              >
                                ↺ 清空装备
                              </button>
                            </div>
                          </div>

                          <div className="op-custom-list">
                            {curBaseRoster.operatives.map((origOp, idx) => {
                              const custOp = curCustomRoster.operatives[idx] || origOp;
                              const opCfg = curSquadCustom[origOp.templateId] ?? {};
                              const selectedWepOpt = opCfg.weaponOptionId ?? 'default';
                              const equippedIds = opCfg.personalGearIds ?? [];
                              const initOrder: OrderState =
                                opCfg.initialOrder ?? 'conceal';
                              const weaponOptions = getOperativeWeaponOptions(origOp);
                              const availableGear =
                                getAvailablePersonalWargearForOperative(
                                  curBaseRoster.factionId,
                                  origOp,
                                  custOp.weapons
                                );
                              const skinForOp = isEditingEnemy
                                ? DEFAULT_SKIN_ID
                                : equippedPlayerSkinId;

                              return (
                                <div
                                  key={origOp.templateId}
                                  id={`custom-op-${origOp.templateId}`}
                                  className="op-custom-row"
                                >
                                  <div className="op-custom-head">
                                    <button
                                      type="button"
                                      className="op-custom-id-btn"
                                      onClick={() => {
                                        sfx.playClick();
                                        setInspectTarget({
                                          template: custOp,
                                          roster: curCustomRoster,
                                          equipment: curEquipment,
                                        });
                                      }}
                                      title="点击查看完整数据卡"
                                    >
                                      <img
                                        src={getOperativeDataUrl(
                                          custOp,
                                          false,
                                          skinForOp
                                        )}
                                        alt={custOp.shortName}
                                        className="kt-chibi-img op-custom-avatar"
                                      />
                                      <div>
                                        <div className="op-custom-name">
                                          {custOp.name}{' '}
                                          <span className="info-hint">ⓘ</span>
                                        </div>
                                        <div className="op-custom-stats">
                                          <span>HP {custOp.wounds}</span> ·{' '}
                                          <span>移 {custOp.move}&quot;</span> · APL{' '}
                                          {custOp.apl} · 甲{' '}
                                          {custOp.invulnSave
                                            ? `${custOp.invulnSave}+无敌`
                                            : `${custOp.save}+`}
                                        </div>
                                      </div>
                                    </button>

                                    <div className="order-mini-toggle-group">
                                      <button
                                        type="button"
                                        className={`order-mini-toggle conceal ${
                                          initOrder === 'conceal' ? 'active' : ''
                                        }`}
                                        onClick={() =>
                                          handleSetInitialOrder(
                                            origOp.templateId,
                                            'conceal'
                                          )
                                        }
                                      >
                                        ▼ 隐蔽
                                      </button>
                                      <button
                                        type="button"
                                        className={`order-mini-toggle engage ${
                                          initOrder === 'engage' ? 'active' : ''
                                        }`}
                                        onClick={() =>
                                          handleSetInitialOrder(
                                            origOp.templateId,
                                            'engage'
                                          )
                                        }
                                      >
                                        ▲ 交战
                                      </button>
                                    </div>
                                  </div>

                                  {weaponOptions.length > 1 ? (
                                    <div className="op-weapon-options">
                                      <span className="op-sub-label">⚔️ 主副武备：</span>
                                      <div className="op-weapon-pills">
                                        {weaponOptions.map((wOpt) => (
                                          <button
                                            key={wOpt.id}
                                            type="button"
                                            className={`wep-opt-btn ${
                                              selectedWepOpt === wOpt.id
                                                ? 'active'
                                                : ''
                                            }`}
                                            onClick={() =>
                                              handleSelectWeaponOption(
                                                origOp.templateId,
                                                wOpt.id
                                              )
                                            }
                                            title={wOpt.summary}
                                          >
                                            {wOpt.label}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="op-default-wep-line">
                                      ⚔️ 标配武备：
                                      {custOp.weapons.map((w) => w.name).join(' + ')}
                                    </div>
                                  )}

                                  {availableGear.length > 0 && (
                                    <div className="op-gear-section">
                                      <span className="op-sub-label">
                                        🎒 单兵挂载本队专属装备（最多 2 件）：
                                      </span>
                                      <div className="op-gear-chips">
                                        {availableGear.map((gItem) => {
                                          const isEquipped = equippedIds.includes(
                                            gItem.id
                                          );
                                          const cantAfford =
                                            !isEquipped &&
                                            (curTotalEp + gItem.epCost >
                                              MAX_PERSONAL_EP ||
                                              equippedIds.length >= 2);
                                          return (
                                            <button
                                              key={gItem.id}
                                              id={`gear-${origOp.templateId}-${gItem.id}`}
                                              type="button"
                                              className={`gear-chip-btn ${
                                                isEquipped ? 'equipped' : ''
                                              } ${cantAfford ? 'disabled' : ''}`}
                                              disabled={cantAfford}
                                              onClick={() =>
                                                handleTogglePersonalGear(
                                                  origOp.templateId,
                                                  gItem.id
                                                )
                                              }
                                              title={`${gItem.detailDesc}（占 ${gItem.epCost} EP）`}
                                            >
                                              <span>
                                                {isEquipped ? '✅ ' : ''}
                                                {gItem.icon} {gItem.name}
                                              </span>
                                              <em className="gear-ep-tag">
                                                {gItem.epCost}EP
                                              </em>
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

                        {/* Unified 4 EP Equipment Shelf */}
                        <div className="setup-config-card ep-master-card">
                          <div className="eq-sub-block">
                            <div className="eq-sub-header">
                              <span>
                                ⚔️ 【{curBaseRoster.name.split(' · ')[0]}】阵营专属装备
                              </span>
                              <span className="eq-sub-count">
                                已占 {curSpentFactionEp} EP
                              </span>
                            </div>

                            <div className="faction-eq-shelf-grid">
                              {curFactionPool.map((fItem) => {
                                const carriers = curCarrierMap[fItem.id] ?? [];
                                const isMounted = carriers.length > 0;
                                const cantAfford =
                                  !isMounted &&
                                  curTotalEp + fItem.epCost > MAX_PERSONAL_EP;
                                return (
                                  <button
                                    key={fItem.id}
                                    id={`shelf-feq-${fItem.id}`}
                                    type="button"
                                    className={`crit-choice-card feq-card ${
                                      isMounted ? 'active' : ''
                                    }`}
                                    disabled={cantAfford}
                                    onClick={() =>
                                      handleShelfToggleFactionGear(fItem.id)
                                    }
                                    title={fItem.detailDesc}
                                  >
                                    <div className="feq-card-top">
                                      <span className="tac-arch-tag feq-ep">
                                        {fItem.teamWideNonGrot
                                          ? '全队光环'
                                          : '阵营专属'}{' '}
                                        · {fItem.epCost} EP
                                      </span>
                                      {isMounted && (
                                        <span className="feq-carrier-tag">
                                          ✅{' '}
                                          {fItem.teamWideNonGrot
                                            ? '全队老大(非屁精)'
                                            : carriers
                                                .map((c) => c.shortName)
                                                .join(', ')}
                                        </span>
                                      )}
                                    </div>
                                    <div className="crit-choice-name">
                                      {fItem.icon} {fItem.name}
                                    </div>
                                    <div className="crit-choice-desc">
                                      {fItem.shortEffect}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="eq-sub-block" style={{ marginTop: 10 }}>
                            <div className="eq-sub-header">
                              <span>🛠️ 战区通用装备 · 每件 1 EP</span>
                              <span className="eq-sub-count">
                                已占 {curEquipment.length} EP
                              </span>
                            </div>

                            <div className="universal-eq-compact-grid">
                              {EQUIPMENT_CARDS.map((eq) => {
                                const chosen = curEquipment.includes(eq.id);
                                const cantAfford =
                                  !chosen && curTotalEp + 1 > MAX_PERSONAL_EP;
                                const meta = getEquipmentRichMeta(eq.id);
                                return (
                                  <button
                                    key={eq.id}
                                    id={`select-eq-${eq.id}`}
                                    type="button"
                                    className={`crit-choice-card ueq-card ${
                                      chosen ? 'active' : ''
                                    }`}
                                    disabled={cantAfford}
                                    onClick={() => toggleUniversalEquipment(eq.id)}
                                    title={meta.howToUse}
                                  >
                                    <div className="feq-card-top">
                                      <span className="tac-arch-tag">通用 · 1 EP</span>
                                      <span className="ueq-kind-note">
                                        {meta.tagLabel}
                                      </span>
                                    </div>
                                    <div className="crit-choice-name">
                                      {chosen ? '✅ ' : ''}
                                      {eq.icon} {eq.name}
                                    </div>
                                    <div className="crit-choice-desc">
                                      {eq.summary}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>

                        {/* PVP Private Secret Tac Op & Primary Bet */}
                        {mode === 'pvp' && (
                          <div
                            id="pvp-secret-cards-config"
                            className="setup-config-card pvp-secret-pick-card"
                          >
                            <div
                              className="col-section-banner"
                              style={{ marginBottom: 8 }}
                            >
                              <span>
                                ③ 私密暗牌：{isEditingEnemy ? '🔴 2P 红方' : '🔵 1P 蓝方'}【机密战术卡】与【秘密主攻押注】
                              </span>
                            </div>
                            <div className="crit-cards-grid">
                              {curAvailableTacOps.map((to) => (
                                <button
                                  key={to.id}
                                  id={`pvp-tacop-${to.id}`}
                                  type="button"
                                  className={`crit-choice-card tac ${
                                    curActiveTacOp.id === to.id ? 'active' : ''
                                  }`}
                                  onClick={() => {
                                    sfx.playClick();
                                    if (isEditingEnemy) {
                                      setEnemyTacOpId(to.id);
                                    } else {
                                      setSelectedTacOpId(to.id);
                                    }
                                  }}
                                >
                                  <div className="feq-card-top">
                                    <span className="tac-arch-tag">
                                      {to.archetypeName}
                                    </span>
                                    {curActiveTacOp.id === to.id && (
                                      <span className="tac-rec-badge">
                                        🔒 已选暗牌
                                      </span>
                                    )}
                                  </div>
                                  <div className="crit-choice-name">
                                    🃏 {to.name}
                                  </div>
                                  <div className="crit-choice-desc">
                                    {to.scoringDesc}
                                  </div>
                                </button>
                              ))}
                            </div>

                            <div className="primary-op-bet-row">
                              <span>⭐ 秘密主攻押注（终局 +50% 加成）：</span>
                              <div className="diff-pills">
                                {(
                                  [
                                    ['crit', '🔒 押注主要任务'],
                                    ['tac', '🔒 押注机密战术卡'],
                                    ['kill', '🔒 押注歼灭路线'],
                                  ] as const
                                ).map(([val, label]) => (
                                  <button
                                    key={val}
                                    id={`pvp-primary-${val}`}
                                    type="button"
                                    className={`mini-pill ${
                                      curPrimaryOp === val ? 'active' : ''
                                    }`}
                                    onClick={() => {
                                      sfx.playClick();
                                      if (isEditingEnemy) {
                                        setEnemyPrimaryOp(val);
                                      } else {
                                        setPrimaryOp(val);
                                      }
                                    }}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </section>
                    </div>

                    <footer className="setup-bottom-bar">
                      <div className="squad-preview-strip">
                        {curCustomRoster.operatives.map((op) => {
                          const wgTags = getOperativeWargearTags(op);
                          const initOrder =
                            curSquadCustom[op.templateId]?.initialOrder ?? 'conceal';
                          return (
                            <button
                              key={op.templateId}
                              type="button"
                              className="squad-portrait-tile"
                              onClick={() => {
                                sfx.playClick();
                                setInspectTarget({
                                  template: op,
                                  roster: curCustomRoster,
                                  equipment: curEquipment,
                                });
                              }}
                            >
                              <span
                                className={`preview-order-dot ${
                                  initOrder === 'engage' ? 'eng' : 'con'
                                }`}
                              >
                                {initOrder === 'engage' ? '▲交战' : '▼隐蔽'}
                              </span>
                              <img
                                src={getOperativeDataUrl(
                                  op,
                                  false,
                                  isEditingEnemy
                                    ? DEFAULT_SKIN_ID
                                    : equippedPlayerSkinId
                                )}
                                alt={op.shortName}
                                className="kt-chibi-img squad-portrait-img"
                              />
                              <span className="squad-portrait-name">
                                {op.shortName}
                              </span>
                              {wgTags[0] && (
                                <span className="squad-wg-mini-tag">
                                  {wgTags[0]}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {mode === 'pvp' && advancedStep === 'squad' ? (
                        <button
                          id="go-pvp-handover-btn"
                          type="button"
                          className="kt-yellow-cta launch-btn"
                          onClick={() => {
                            sfx.playStormOrBuff();
                            setMobileStep1Tab('team');
                            setAdvancedStep('pvp_handover');
                          }}
                        >
                          <span>🔒 锁定 1P 蓝方配置 · 递交设备给 2P 红方 ▸</span>
                        </button>
                      ) : mode === 'pvp' && advancedStep === 'pvp_p2' ? (
                        <button
                          id="lock-pvp-p2-go-step3-btn"
                          type="button"
                          className="kt-yellow-cta launch-btn"
                          onClick={() => {
                            sfx.playStormOrBuff();
                            setAdvancedStep('mission');
                          }}
                        >
                          <span>
                            🔒 锁定 2P 红方配置 · 下一步：公布双方阵容 &amp; Roll 地图 ▸
                          </span>
                        </button>
                      ) : (
                        <button
                          id="go-step2-mission-btn"
                          type="button"
                          className="kt-yellow-cta launch-btn"
                          onClick={() => {
                            sfx.playClick();
                            setAdvancedStep('mission');
                          }}
                        >
                          <span>
                            🛡️ 确认小队与配装 · 下一步：双 D6 抽签与棋钟 ▸
                          </span>
                        </button>
                      )}
                    </footer>
                  </>
                )}

                {/* PVP PRIVACY HANDOVER CURTAIN */}
                {advancedStep === 'pvp_handover' && (
                  <div className="pvp-handover-stage">
                    <div className="pvp-handover-curtain">
                      <div className="phc-seal-icon">📱🔒</div>
                      <span className="phc-step-pill">
                        同屏双人防窥交接 · PASS &amp; PLAY PRIVACY SHIELD
                      </span>
                      <h2>🔵 1P 蓝方全部配置与暗牌已加密封存！</h2>
                      <p className="phc-lead">
                        请现在将设备递交给 <strong>🔴 2P 红方指挥官</strong>。
                      </p>
                      <div className="phc-actions">
                        <button
                          id="unlock-pvp-p2-btn"
                          type="button"
                          className="kt-yellow-cta launch-btn"
                          onClick={() => {
                            sfx.playClick();
                            setMobileStep1Tab('team');
                            setAdvancedStep('pvp_p2');
                          }}
                        >
                          <span>🔴 我是 2P 红方指挥官 · 开始红方独立配置 ▸</span>
                        </button>
                        <button
                          id="abort-pvp-blind-btn"
                          type="button"
                          className="cream-rivet-btn"
                          onClick={() => {
                            sfx.playClick();
                            setMode('pve');
                            setAdvancedStep('closed');
                          }}
                        >
                          ↺ 放弃双人盲选
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* ADVANCED STEP 2: DUAL D6 ROLL-OFF, 9 MAPS, TAC OP, PRIMARY BET & CHESS CLOCK */}
                {advancedStep === 'mission' && (
                  <>
                    {mode === 'pvp' && (
                      <section
                        id="pvp-simultaneous-reveal-panel"
                        className="pvp-simultaneous-reveal-panel"
                      >
                        <div className="pvp-sr-header">
                          <div>
                            <span className="pvp-sr-kicker">
                              ⚔️ 双方明牌编制同时揭晓 · 机密暗牌继续保密 🔒
                            </span>
                            <h3>
                              🔵 {playerRoster.name} ({totalSquadEp} EP) vs 🔴{' '}
                              {customizedEnemyRoster.name} ({enemyTotalSquadEp} EP)
                            </h3>
                          </div>
                          <button
                            type="button"
                            className="cream-rivet-btn"
                            onClick={() => {
                              sfx.playClick();
                              setAdvancedStep('squad');
                            }}
                          >
                            ↺ 重新盲选
                          </button>
                        </div>
                      </section>
                    )}

                    <div className="setup-columns step2-lr-grid">
                      {/* LEFT: Dual D6 Map & Crit Op Roll-off */}
                      <section className="setup-col mob-show">
                        <div className="col-section-banner">
                          <span>
                            ① 双 D6 抽签：全 {KILLZONES.length} 张杀戮区地图 &amp;{' '}
                            {CRIT_OPS.length} 张主任务卡
                          </span>
                        </div>

                        <div className="setup-config-card mission-roll-arena">
                          <div className="config-label-row">
                            <span>🎲 赛前公开抽签</span>
                            <button
                              id="toggle-manual-mission-btn"
                              type="button"
                              className={`mini-pill ${
                                manualMissionPick ? 'active' : ''
                              }`}
                              onClick={() => {
                                sfx.playClick();
                                setManualMissionPick((v) => !v);
                              }}
                            >
                              {manualMissionPick ? '收起手动挑卡' : '手动指定地图/任务'}
                            </button>
                          </div>

                          <button
                            id="roll-map-and-crit-btn"
                            type="button"
                            className="ploy-cast-btn roll-both-cta"
                            onClick={triggerRollBothMapAndCrit}
                            disabled={rollingMap || rollingCrit}
                            style={{ marginBottom: 10 }}
                          >
                            🎲 投掷双 D6 抽取【杀戮区地图 + 主要任务卡】
                          </button>

                          <div className="mission-dice-pair">
                            <div className="mission-die-card">
                              <div className="mission-die-top">
                                <PixelD6Cube
                                  value={mapRollVal}
                                  variant={
                                    mapRollVal !== undefined ? 'blue' : 'unrolled'
                                  }
                                  diceSkinId={profile.equippedCosmetics.vfxId}
                                  isTumbling={rollingMap}
                                  label={
                                    mapRollVal !== undefined
                                      ? `地图骰: ${mapRollVal}点`
                                      : '待投地图骰'
                                  }
                                />
                                <div className="mission-die-meta">
                                  <div className="die-table-title">
                                    🗺️ 杀戮区 ({KILLZONES.length} 图)
                                  </div>
                                  <div className="die-table-lines">
                                    <span>1–2：沃库斯 · 3：绞架暗渊</span>
                                    <span>4：芬里斯 · 5–6：哈米吉多顿(6图)</span>
                                  </div>
                                  <button
                                    id="roll-killzone-btn"
                                    type="button"
                                    className="cream-rivet-btn subtle roll-single-btn"
                                    onClick={triggerRollKillzone}
                                    disabled={rollingMap}
                                  >
                                    🎲 单投地图骰
                                  </button>
                                </div>
                              </div>

                              <div className="rolled-result-box">
                                <div className="rolled-card-title">
                                  {activeKillzone.name}
                                </div>
                                <div className="rolled-card-desc">
                                  {activeKillzone.subtitle}
                                </div>
                                {isArmageddonMapId(activeKillzone.id) && (
                                  <div className="armageddon-submap-bar">
                                    <span className="armageddon-submap-label">
                                      布局:
                                    </span>
                                    {ARMAGEDDON_MAP_IDS.map((agId, idx) => (
                                      <button
                                        key={agId}
                                        type="button"
                                        className={`armageddon-submap-pill ${
                                          activeKillzone.id === agId ? 'active' : ''
                                        }`}
                                        onClick={() => {
                                          sfx.playClick();
                                          setKillzoneId(agId);
                                        }}
                                      >
                                        M{idx + 1}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                <div className="setup-map-preview-mini">
                                  <KillzonePreviewSvg
                                    killzone={activeKillzone}
                                    compact
                                    showLegend={false}
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="mission-die-card">
                              <div className="mission-die-top">
                                <PixelD6Cube
                                  value={critRollVal}
                                  variant={
                                    critRollVal !== undefined ? 'crit' : 'unrolled'
                                  }
                                  diceSkinId={profile.equippedCosmetics.vfxId}
                                  isTumbling={rollingCrit}
                                  label={
                                    critRollVal !== undefined
                                      ? `主任务: ${critRollVal}点`
                                      : '待投任务骰'
                                  }
                                />
                                <div className="mission-die-meta">
                                  <div className="die-table-title">
                                    🚩 主要任务表 (D6)
                                  </div>
                                  <div className="die-table-lines">
                                    <span>1：轨道传输 · 2：稳固 · 3：搜刮</span>
                                    <span>4：情报 · 5：信号 · 6：破译</span>
                                  </div>
                                  <button
                                    id="roll-critop-btn"
                                    type="button"
                                    className="cream-rivet-btn subtle roll-single-btn"
                                    onClick={triggerRollCritOp}
                                    disabled={rollingCrit}
                                  >
                                    🎲 单投任务骰
                                  </button>
                                </div>
                              </div>

                              <div className="rolled-result-box">
                                <div className="rolled-card-title">
                                  {activeCritOp.name}
                                </div>
                                <div className="rolled-card-desc">
                                  {activeCritOp.shortRule}
                                </div>
                              </div>
                            </div>
                          </div>

                          {manualMissionPick && (
                            <div className="manual-mission-drawer">
                              <div className="manual-sub-label">
                                🗺️ 手动切换杀戮区地图（共 {KILLZONES.length} 张）：
                              </div>
                              <div className="killzone-cards-grid">
                                {KILLZONES.map((kz) => (
                                  <button
                                    key={kz.id}
                                    id={`select-killzone-${kz.id}`}
                                    type="button"
                                    className={`kz-choice-card ${
                                      killzoneId === kz.id ? 'active' : ''
                                    }`}
                                    onClick={() => {
                                      sfx.playClick();
                                      setMapRollVal(undefined);
                                      setKillzoneId(kz.id);
                                    }}
                                  >
                                    <div className="tac-arch-tag">
                                      {getKillzoneDiceBadge(kz.id)}
                                    </div>
                                    <div className="kz-choice-title">{kz.name}</div>
                                  </button>
                                ))}
                              </div>

                              <div
                                className="manual-sub-label"
                                style={{ marginTop: 8 }}
                              >
                                🚩 手动切换主要任务卡：
                              </div>
                              <div className="crit-cards-grid">
                                {CRIT_OPS.map((co) => (
                                  <button
                                    key={co.id}
                                    id={`select-critop-${co.id}`}
                                    type="button"
                                    className={`crit-choice-card ${
                                      critOpId === co.id ? 'active' : ''
                                    }`}
                                    onClick={() => {
                                      sfx.playClick();
                                      setCritRollVal(undefined);
                                      setCritOpId(co.id);
                                    }}
                                  >
                                    <div className="tac-arch-tag">
                                      {getCritOpDiceBadge(co.id)}
                                    </div>
                                    <div className="crit-choice-name">
                                      {co.name}
                                    </div>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {mode === 'pve' && (
                          <div className="setup-config-card">
                            <div className="config-label-row">
                              <span>🎯 指定 AI 对手阵容（全 {ALL_ROSTERS.length} 队可选）</span>
                            </div>
                            <div className="enemy-roster-chips">
                              {ALL_ROSTERS.map((r) => (
                                <button
                                  key={r.id}
                                  type="button"
                                  className={`enemy-chip-btn ${
                                    enemyRosterId === r.id ? 'active' : ''
                                  }`}
                                  onClick={() => {
                                    sfx.playClick();
                                    setEnemyFactionId(r.factionId);
                                    setEnemyRosterId(r.id);
                                    const vt = TAC_OPS.find((t) =>
                                      r.archetypes.includes(t.archetype)
                                    );
                                    if (vt) setEnemyTacOpId(vt.id);
                                  }}
                                >
                                  {r.badgeIcon}{' '}
                                  {r.name.replace('太空野狼 · ', '野狼·')}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </section>

                      {/* RIGHT: Chess Clock + Tac Op & Secret Primary Bet */}
                      <section className="setup-col mob-show">
                        <div className="col-section-banner">
                          <span>② 三段式对弈棋钟 &amp; 机密战术卡 / 主攻押注</span>
                        </div>

                        <div className="setup-config-card">
                          <div className="config-label-row">
                            <span>⏱️ 三段式棋钟预设（步时 + 备用时 → 10s 快棋）</span>
                          </div>
                          <div className="clock-toggle-pills">
                            <button
                              type="button"
                              className={`mini-pill ${
                                clockPreset === 'standard_60_180' ? 'active' : ''
                              }`}
                              onClick={() => setClockPreset('standard_60_180')}
                            >
                              ⏱️ 标准 (1分+备3分→10s)
                            </button>
                            <button
                              type="button"
                              className={`mini-pill ${
                                clockPreset === 'long_90_300' ? 'active' : ''
                              }`}
                              onClick={() => setClockPreset('long_90_300')}
                            >
                              🕰️ 慢棋 (1分30+备5分→10s)
                            </button>
                            <button
                              type="button"
                              className={`mini-pill ${
                                clockPreset === 'unlimited' ? 'active' : ''
                              }`}
                              onClick={() => setClockPreset('unlimited')}
                            >
                              ♾️ 休闲无限时
                            </button>
                          </div>
                        </div>

                        {mode !== 'pvp' && (
                          <div className="setup-config-card">
                            <div className="config-label-row">
                              <span>🃏 机密战术卡 · TAC OP</span>
                            </div>
                            <div className="crit-cards-grid">
                              {availableTacOps.map((to) => (
                                <button
                                  key={to.id}
                                  type="button"
                                  className={`crit-choice-card tac ${
                                    activeTacOp.id === to.id ? 'active' : ''
                                  }`}
                                  onClick={() => {
                                    sfx.playClick();
                                    setSelectedTacOpId(to.id);
                                  }}
                                >
                                  <div className="feq-card-top">
                                    <span className="tac-arch-tag">
                                      {to.archetypeName}
                                    </span>
                                    {to.id === recommendedTacOpId && (
                                      <span className="tac-rec-badge">⭐ 推荐</span>
                                    )}
                                  </div>
                                  <div className="crit-choice-name">{to.name}</div>
                                  <div className="crit-choice-desc">
                                    {to.scoringDesc}
                                  </div>
                                </button>
                              ))}
                            </div>

                            <div className="primary-op-bet-row">
                              <span>🔒 秘密主攻押注（终局 +50%）：</span>
                              <div className="diff-pills">
                                {(
                                  [
                                    ['crit', '押注主任务'],
                                    ['tac', '押注机密卡'],
                                    ['kill', '押注歼灭分'],
                                  ] as const
                                ).map(([val, label]) => (
                                  <button
                                    key={val}
                                    type="button"
                                    className={`mini-pill ${
                                      primaryOp === val ? 'active' : ''
                                    }`}
                                    onClick={() => setPrimaryOp(val)}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}

                        {mode === 'pvp' && (
                          <div className="setup-rule-callout">
                            <div className="callout-head">
                              <strong>🔒 同屏双人防窥与交替部署说明</strong>
                            </div>
                            <p>
                              进入战场后由蓝红双方轮流在各自 4&quot; 部署区落子并确认隐蔽/交战姿态；双方机密战术卡与秘密押注在主动亮牌与终局结算前严格保密。
                            </p>
                          </div>
                        )}
                      </section>
                    </div>

                    <footer className="setup-bottom-bar step2-footer-row">
                      <button
                        type="button"
                        className="cream-rivet-btn step2-back-btn"
                        onClick={() => {
                          sfx.playClick();
                          setAdvancedStep('squad');
                        }}
                      >
                        ‹ 上一步：调整队伍与装备
                      </button>

                      <button
                        id="confirm-squad-launch-btn"
                        type="button"
                        className="kt-yellow-cta launch-btn"
                        onClick={handleAdvancedLaunch}
                      >
                        <span>
                          {mode === 'pvp'
                            ? '⚔️ 双方确认战区与任务 · 进入交替部署 ▸'
                            : '⚔️ 摆盘入座 · 进入杀戮区对弈 ▸'}
                        </span>
                      </button>
                    </footer>
                  </>
                )}
                  </div>
                </section>
              </div>
            )}
          </section>
        )}

        {/* ==================== TAB 2: BOOTCAMP & ENDGAME PUZZLES ==================== */}
        {activeHubTab === 'bootcamp' && (
          <div className="hub-panel-scroll-inner">
            <BootcampAndPuzzlesPanel
              profile={profile}
              onUpdateProfile={commitProfileUpdate}
              onLaunchBattleState={onStartBattleState}
            />
          </div>
        )}

        {/* ==================== TAB 3: ARMORY & COSMETICS SHOP ==================== */}
        {activeHubTab === 'armory' && (
          <div className="hub-panel-scroll-inner">
            <ArmoryAndShopPanel
              profile={profile}
              selectedRosterId={selectedRosterId}
              onSelectActiveRoster={handleSelectPlayerRosterSafe}
              onUpdateProfile={commitProfileUpdate}
              onInspectOperative={(template, roster) =>
                setInspectTarget({ template, roster })
              }
              onOpenRosterInLibrary={(rid) => openLibrary('factions', rid)}
              initialSubTab={armoryInitialSubTab}
            />
          </div>
        )}

        {/* ==================== TAB 4: COMMANDER CAREER ==================== */}
        {activeHubTab === 'career' && (
          <div className="hub-panel-scroll-inner">
            <CommanderCareerPanel
              profile={profile}
              onOpenAuthModal={() => setShowAuthModal(true)}
              onOpenLibrary={(tab) => openLibrary(tab)}
              onJumpToArmory={() => jumpToArmory('recruit')}
            />
          </div>
        )}
      </main>

      {/* ==================== LOCKED BOTTOM GAME SCENE NAVIGATION DOCK ==================== */}
      <nav className="hub-primary-tabs" aria-label="大厅主导航">
        <button
          id="hub-tab-battle"
          type="button"
          className={`hub-primary-tab-btn ${activeHubTab === 'battle' ? 'active' : ''}`}
          onClick={() => switchHubTab('battle')}
        >
          <span className="hub-tab-icon" aria-hidden="true">⚔️</span>
          <span className="hub-tab-label">营地</span>
        </button>

        <button
          id="hub-tab-bootcamp"
          type="button"
          className={`hub-primary-tab-btn ${activeHubTab === 'bootcamp' ? 'active' : ''}`}
          onClick={() => switchHubTab('bootcamp')}
        >
          <span className="hub-tab-icon" aria-hidden="true">🎓</span>
          <span className="hub-tab-label">试炼</span>
          <span
            className={`hub-tab-pip ${
              remainingBootcampGold > 0 ? 'gold' : 'graduated'
            }`}
          >
            {remainingBootcampGold > 0 ? `${remainingBootcampGold}🪙` : '✓'}
          </span>
        </button>

        <button
          id="hub-tab-armory"
          type="button"
          className={`hub-primary-tab-btn ${activeHubTab === 'armory' ? 'active' : ''}`}
          onClick={() => switchHubTab('armory')}
        >
          <span className="hub-tab-icon" aria-hidden="true">🛡️</span>
          <span className="hub-tab-label">军械</span>
          {canAffordNewRoster && <span className="hub-tab-pip">新</span>}
        </button>

        <button
          id="hub-tab-career"
          type="button"
          className={`hub-primary-tab-btn ${activeHubTab === 'career' ? 'active' : ''}`}
          onClick={() => switchHubTab('career')}
        >
          <span className="hub-tab-icon" aria-hidden="true">🏅</span>
          <span className="hub-tab-label">生涯</span>
        </button>
      </nav>

      {/* ==================== SHARED MODALS ==================== */}
      {showAuthModal && (
        <AccountAuthModal
          profile={profile}
          onUpdateProfile={commitProfileUpdate}
          onClose={() => setShowAuthModal(false)}
        />
      )}

      {inspectTarget && (
        <OperativeDetailModal
          template={inspectTarget.template}
          factionLabel={inspectTarget.roster.name}
          bannerColor={inspectTarget.roster.themeColor}
          teamEquipment={inspectTarget.equipment}
          onClose={() => {
            setInspectTarget(null);
            setCampSelectedOpId(null);
          }}
        />
      )}

      {showCodex && <CodexModal onClose={() => setShowCodex(false)} />}

      {showLibrary && (
        <TacticalLibraryModal
          initialTab={libraryTab}
          initialKillzoneId={killzoneId}
          initialRosterId={libraryRosterId ?? basePlayerRoster.id}
          onSelectKillzoneForBattle={(pickedKzId) => {
            setMapRollVal(undefined);
            setKillzoneId(pickedKzId);
            setManualMissionPick(true);
            setActiveHubTab('battle');
            setShowDailyChestPopover(false);
            setShowFriendDrawer(false);
            setAdvancedStep('mission');
          }}
          onClose={() => setShowLibrary(false)}
        />
      )}

      {showLlmModal && (
        <LlmAiConfigModal
          onSave={() => {}}
          onClose={() => setShowLlmModal(false)}
        />
      )}
    </div>
  );
};
