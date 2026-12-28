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
  createDefaultCommanderAccount,
  getQuickPlayPresetForRoster,
  isRosterUnlocked,
  normalizeCommanderAccount,
  resolveSelectablePlayerRosterId,
  saveRosterLoadoutPreset,
} from '../data/commanderProgression';
import {
  DEFAULT_SKIN_ID,
  ROSTER_UNLOCK_CATALOG,
  getCommanderAvatarById,
} from '../data/cosmetics';
import { BOOTCAMP_STAGES } from '../data/bootcamp';
import { getRankInfoFromElo } from '../data/matchmaking';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import { stripLeadingEmojiNoise } from '../data/ktGlossary';
import { rollD6 } from '../engine/combat';
import { createInitialGameState } from '../engine/gameLogic';
import { type LlmAiConfig, loadLlmAiConfig } from '../engine/llmAi';
import { sfx } from '../engine/sfx';
import { apiClient, platformShare, platformStorage } from '../platform';
import {
  getFactionEmblemDataUrl,
  getFactionHeroDataUrl,
  getOperativeDataUrl,
  getSpriteArchetypeDataUrl,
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
import { KtOperativeCard } from './KtDatacardSystem';
import {
  UI_THEME_CHANGE_EVENT,
  UI_THEME_STORAGE_KEY,
} from './UiThemeSwitcher';
import './hub-v2.css';

export interface SetupScreenProps {
  onStartBattleState: (initialState: GameState) => void;
  accountProfile?: CommanderAccountProfile;
  onAccountProfileChange?: (next: CommanderAccountProfile) => void;
}

type HubPrimaryTab = 'squads' | 'battle' | 'trials' | 'codex';
type PvpWizardStep = 'closed' | 'pvp_p1' | 'pvp_handover' | 'pvp_p2' | 'pvp_reveal';
type CustomModalTab = 'room' | 'hotseat' | 'practice';
type ClockPresetId = 'unlimited' | 'standard_60_180' | 'blitz_30_60';

const CLOCK_PRESETS: Record<ClockPresetId, MatchClockConfig> = {
  unlimited: {
    enabled: false,
    stepSeconds: 0,
    reserveSeconds: 0,
    blitzSeconds: 10,
  },
  standard_60_180: {
    enabled: true,
    stepSeconds: 60,
    reserveSeconds: 180,
    blitzSeconds: 10,
  },
  blitz_30_60: {
    enabled: true,
    stepSeconds: 30,
    reserveSeconds: 60,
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

  // Sync unified dark sci-fi tactical terminal theme ('glass') on mount unless ?ui=arcade is explicitly set
  useEffect(() => {
    let explicitArcade = false;
    try {
      const search = globalThis.location?.search;
      if (search) {
        const raw = new URLSearchParams(search).get('ui')?.trim().toLowerCase();
        if (raw === 'a' || raw === 'arcade') explicitArcade = true;
      }
    } catch {
      // Ignore restricted location access
    }
    if (!explicitArcade) {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.setAttribute('data-ui-theme', 'glass');
        document.documentElement.setAttribute('data-kt-ui', 'glass');
      }
      platformStorage.setItem(UI_THEME_STORAGE_KEY, 'glass');
      if (typeof CustomEvent !== 'undefined') {
        globalThis.dispatchEvent?.(
          new CustomEvent(UI_THEME_CHANGE_EVENT, { detail: 'glass' })
        );
      }
    }
  }, []);

  const rankInfo = useMemo(
    () => getRankInfoFromElo(profile.stats.elo),
    [profile.stats.elo]
  );
  const commanderAvatar = useMemo(
    () => getCommanderAvatarById(profile.avatarId),
    [profile.avatarId]
  );
  const commanderAvatarUrl = useMemo(
    () => getSpriteArchetypeDataUrl(commanderAvatar.sprite),
    [commanderAvatar.sprite]
  );

  // 4-Tab Pure Navigation Hub ('squads' | 'battle' | 'trials' | 'codex')
  const [activeHubTab, setActiveHubTab] = useState<HubPrimaryTab>('battle');
  const [armoryInitialSubTab, setArmoryInitialSubTab] =
    useState<ArmorySubTab>('recruit');
  const [hubToast, setHubToast] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);

  // Battle Mode, AI, Clock & Pre-Game Ritual State
  const [mode, setMode] = useState<GameMode>('pve');
  const [isRankedMatch, setIsRankedMatch] = useState<boolean>(true);
  const [clockPreset, setClockPreset] = useState<ClockPresetId>('standard_60_180');
  const activeClockConfig = CLOCK_PRESETS[clockPreset];
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>('veteran');
  const [coachMode, setCoachMode] = useState<boolean>(true);
  const [soundMuted, setSoundMuted] = useState<boolean>(sfx.muted);
  const [bgmMuted, setBgmMuted] = useState<boolean>(sfx.bgmMuted);
  const [llmConfig, setLlmConfig] = useState<LlmAiConfig>(() => loadLlmAiConfig());

  useEffect(() => {
    sfx.setSoundscapeState('lobby');
  }, []);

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

  // Pre-Game Ritual: 2D6 Map & Crit Op Roll, Tac Op & Primary Bet
  const [showPreGameRitual, setShowPreGameRitual] = useState<boolean>(false);
  const [showRitualEqTweak, setShowRitualEqTweak] = useState<boolean>(false);
  const [killzoneId, setKillzoneId] = useState<KillzoneMap['id']>('volkus');
  const [critOpId, setCritOpId] = useState<CritOpCard['id']>('transmission');
  const [mapRollVal, setMapRollVal] = useState<number | undefined>(undefined);
  const [critRollVal, setCritRollVal] = useState<number | undefined>(undefined);
  const [rollingMap, setRollingMap] = useState<boolean>(false);
  const [rollingCrit, setRollingCrit] = useState<boolean>(false);
  const [manualMissionPick, setManualMissionPick] = useState<boolean>(false);

  const [selectedTacOpId, setSelectedTacOpId] =
    useState<TacOpCard['id']>('stalk_target');
  const [enemyTacOpId, setEnemyTacOpId] =
    useState<TacOpCard['id']>('central_control');
  const [primaryOp, setPrimaryOp] = useState<PrimaryOpChoice>('crit');
  const [enemyPrimaryOp, setEnemyPrimaryOp] = useState<PrimaryOpChoice>('crit');

  // Unified 4 EP Equipment Pool (Auto-synced with Squads tab)
  const [playerEquipment, setPlayerEquipment] = useState<EquipmentId[]>([
    'eq_smoke_grenade',
    'eq_purity_talisman',
  ]);
  const [squadCustomByRoster, setSquadCustomByRoster] = useState<
    Record<string, SquadCustomConfig>
  >(() => ({
    sw_wolf_scouts: getQuickPlayPresetForRoster('sw_wolf_scouts').squadCustom,
    sw_strike_pack: getQuickPlayPresetForRoster('sw_strike_pack').squadCustom,
    ...profile.savedLoadouts,
  }));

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

  // Friend / Custom Duel Modal & Hotseat Blind 2P Wizard
  const [showFriendDrawer, setShowFriendDrawer] = useState<boolean>(() =>
    Boolean(platformShare.getBootRoomInviteCode())
  );
  const [customModalTab, setCustomModalTab] = useState<CustomModalTab>('room');
  const [pvpStep, setPvpStep] = useState<PvpWizardStep>('closed');
  const [mobilePvpTab, setMobilePvpTab] = useState<'team' | 'loadout'>('team');

  // Online Room PVP state (100% platform.apiClient & platform.share)
  const [roomHostCode, setRoomHostCode] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState<string>(
    () => platformShare.getBootRoomInviteCode() ?? ''
  );
  const [roomStatusMsg, setRoomStatusMsg] = useState<string | null>(null);

  // Camp Diorama Selection & Modals
  const [campSelectedOpId, setCampSelectedOpId] = useState<string | null>(null);
  const [inspectTarget, setInspectTarget] = useState<{
    template: OperativeTemplate;
    roster: RosterDefinition;
    equipment?: EquipmentId[];
  } | null>(null);
  const [showCareerModal, setShowCareerModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showCodex, setShowCodex] = useState(false);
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

  const openCodexTab = (
    tab: TacticalLibraryTab = 'maps',
    rosterId?: RosterVariantId
  ) => {
    sfx.playClick();
    setLibraryTab(tab);
    setLibraryRosterId(rosterId);
    setShowPreGameRitual(false);
    setShowFriendDrawer(false);
    setPvpStep('closed');
    setShowCareerModal(false);
    setActiveHubTab('codex');
  };

  const switchHubTab = (nextTab: HubPrimaryTab) => {
    sfx.playClick();
    setActiveHubTab(nextTab);
    if (nextTab !== 'battle') {
      setShowPreGameRitual(false);
      setShowFriendDrawer(false);
      setPvpStep('closed');
    }
  };

  const jumpToSquads = (sub: ArmorySubTab = 'recruit') => {
    sfx.playClick();
    setArmoryInitialSubTab(sub);
    setActiveHubTab('squads');
    setShowPreGameRitual(false);
    setShowFriendDrawer(false);
    setPvpStep('closed');
    setShowCareerModal(false);
  };

  const isEditingEnemy = mode === 'pvp' && pvpStep === 'pvp_p2';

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

  // Desktop/Foldable persistent right inspector operative (defaults to leader)
  const activeInspectorOp = useMemo(() => {
    if (campSelectedOpId) {
      const found = playerRoster.operatives.find(
        (o) => o.templateId === campSelectedOpId
      );
      if (found) return found;
    }
    return playerRoster.operatives[0];
  }, [playerRoster.operatives, campSelectedOpId]);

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
  const curSpentFactionEp = isEditingEnemy ? enemySpentFactionEp : spentFactionEp;
  const curTotalEp = isEditingEnemy ? enemyTotalSquadEp : totalSquadEp;
  const curFactionId = isEditingEnemy
    ? enemyFactionId
    : basePlayerRoster.factionId;
  const curRosterId = isEditingEnemy ? enemyRosterId : selectedRosterId;
  const curAvailableTacOps = isEditingEnemy ? availableEnemyTacOps : availableTacOps;
  const curActiveTacOp = isEditingEnemy ? activeEnemyTacOp : activeTacOp;
  const curPrimaryOp = isEditingEnemy ? enemyPrimaryOp : primaryOp;

  // Cosmetics & Emblem for Camp Diorama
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

  const winRate =
    profile.stats.totalMatches > 0
      ? Math.round((profile.stats.wins / profile.stats.totalMatches) * 100)
      : 0;

  // ==================== 2D6 ROLL MAP & CRIT OP HANDLERS (globalThis.setTimeout) ====================
  const triggerRollKillzone = () => {
    if (rollingMap) return;
    sfx.playDiceClatter(1);
    setRollingMap(true);
    setManualMissionPick(false);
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
    }, 340);
  };

  const triggerRollCritOp = () => {
    if (rollingCrit) return;
    sfx.playDiceClatter(1);
    setRollingCrit(true);
    setManualMissionPick(false);
    const val = rollD6();
    globalThis.setTimeout(() => {
      setCritRollVal(val);
      setCritOpId(resolveCritOpFromD6(val));
      setRollingCrit(false);
    }, 380);
  };

  const triggerRollBothMapAndCrit = () => {
    if (rollingMap || rollingCrit) return;
    sfx.playDiceClatter(2);
    setRollingMap(true);
    setRollingCrit(true);
    setManualMissionPick(false);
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
    }, 340);
    globalThis.setTimeout(() => {
      setCritRollVal(cVal);
      setCritOpId(resolveCritOpFromD6(cVal));
      setRollingCrit(false);
    }, 440);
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
      const nextRosterCfg: SquadCustomConfig = {
        ...curRosterCfg,
        [templateId]: updater(curOpCfg),
      };
      if (!isEditingEnemy && isRosterUnlocked(profile, rosterKey)) {
        commitProfileUpdate(saveRosterLoadoutPreset(profile, rosterKey, nextRosterCfg));
      }
      return {
        ...prevAll,
        [rosterKey]: nextRosterCfg,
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
    sfx.playStanceChange(order);
    updateOperativeCustom(templateId, (prev) => ({
      ...prev,
      initialOrder: order,
    }));
  };

  const handleSelectPlayerRosterSafe = (rosterId: RosterVariantId) => {
    if (!isRosterUnlocked(profile, rosterId)) {
      jumpToSquads('recruit');
      setHubToast({
        tone: 'warn',
        text: '该杀戮小队尚未招募，可在小队页查看完整数据卡并用军功金币解锁。',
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
      const savedCfg =
        squadCustomByRoster[chosen.id] ?? profile.savedLoadouts[chosen.id] ?? {};
      const savedSpent = getTotalSpentPersonalEp(chosen, savedCfg);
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
      jumpToSquads('recruit');
      setHubToast({
        tone: 'warn',
        text: `【${group.name}】尚未解锁，已跳转小队军械库查看数据卡与招募。`,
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
        title: `${profile.nickname} 邀请你加入《杀戮小队》房间 ${code} 对弈`,
      });
      setRoomStatusMsg(
        `约战房间已开启：4 位房号【${code}】，复制链接或转发好友即可入座。`
      );
    } else {
      setRoomStatusMsg(
        res.offline
          ? '当前处于离线单页环境，无法创建联机房，请使用「同屏双人热座」或「开始对战」。'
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
      setRoomStatusMsg('请输入有效的 4 位数字房间号。');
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
          ? '当前离线环境暂不支持在线房间，请使用同屏双人或人机对战。'
          : joinRes.error || '房间不存在或已关闭。'
      );
      return;
    }
    setRoomStatusMsg('已入座，正在等待房主同步战区棋盘...');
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
        setRoomStatusMsg('连接超时，请确认房主页面处于开启状态。');
      }
    }, 600);
  };

  // ==================== PRE-GAME TACTICAL RITUAL & LAUNCH ====================
  const handleOpenPreGameRitual = () => {
    sfx.playClick();
    setMode('pve');
    setShowFriendDrawer(false);
    setPvpStep('closed');
    setShowPreGameRitual(true);
    if (mapRollVal === undefined && critRollVal === undefined && !manualMissionPick) {
      triggerRollBothMapAndCrit();
    }
  };

  const handleLaunchBattle = () => {
    sfx.playStormOrBuff();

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
      text: '已重置局内新手引导，下次标准对局或试炼时将重新提示步骤。',
    });
  };

  const NAV_ITEMS: Array<{
    id: HubPrimaryTab;
    label: string;
    en: string;
    badge?: string;
    badgeTone?: 'cyan' | 'amber';
  }> = [
    {
      id: 'squads',
      label: '小队',
      en: 'SQUADS',
      badge: canAffordNewRoster ? '可招募' : undefined,
      badgeTone: 'cyan',
    },
    {
      id: 'battle',
      label: '对战',
      en: 'BATTLE',
    },
    {
      id: 'trials',
      label: '试炼',
      en: 'TRIALS',
      badge: remainingBootcampGold > 0 ? `+${remainingBootcampGold}` : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'codex',
      label: '百科',
      en: 'CODEX',
    },
  ];

  const renderNavIcon = (id: HubPrimaryTab) => {
    switch (id) {
      case 'squads':
        return (
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M10 2.5 16.5 5v5.2c0 3.7-2.6 6.4-6.5 7.3-3.9-.9-6.5-3.6-6.5-7.3V5L10 2.5Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path d="M10 6.5v6M7 9.5h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        );
      case 'battle':
        return (
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="10" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="10" cy="10" r="2.1" fill="currentColor" />
            <path d="M10 1.8v2.4M10 15.8v2.4M1.8 10h2.4M15.8 10h2.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        );
      case 'trials':
        return (
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M4 15.5h12M6 12.5l4-8.5 4 8.5H6Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>
        );
      case 'codex':
        return (
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M4.2 3.8h4.5c1.1 0 1.3.7 1.3 1.5v10.9c0-.8-.5-1.3-1.5-1.3H4.2V3.8Zm11.6 0h-4.5c-1.1 0-1.3.7-1.3 1.5v10.9c0-.8.5-1.3 1.5-1.3h4.3V3.8Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
        );
    }
  };

  return (
    <div
      className="hub-outer-shell"
      data-ui-theme="glass"
      data-kt-ui="glass"
    >
      {/* ==================== PERSISTENT TOP TERMINAL HEADER BAR ==================== */}
      <TopAccountBar
        profile={profile}
        soundMuted={soundMuted}
        bgmMuted={bgmMuted}
        coachMode={coachMode}
        llmEnabled={llmConfig.enabled}
        onToggleMute={() => {
          sfx.muted = !soundMuted;
          setSoundMuted(sfx.muted);
        }}
        onToggleBgmMute={() => {
          const next = !bgmMuted;
          sfx.setBgmMuted(next);
          setBgmMuted(next);
        }}
        onToggleCoachMode={() => setCoachMode((v) => !v)}
        onResetTutorial={handleResetTutorial}
        onOpenAuthModal={() => setShowAuthModal(true)}
        onJumpToShop={() => jumpToSquads('cosmetics')}
        onOpenLibrary={(tab) => openCodexTab(tab ?? 'maps')}
        onOpenCodex={() => setShowCodex(true)}
        onOpenLlmModal={() => setShowLlmModal(true)}
        onOpenCareerTab={() => setShowCareerModal(true)}
      />

      {/* ==================== 3-DEVICE WORKSPACE BODY (PHONE / FOLDABLE / DESKTOP 3-PANE) ==================== */}
      <div className="hub-workspace-shell">
        {/* DESKTOP LEFT RAIL (>= 1080px ONLY) */}
        <aside className="hub-desktop-left-rail" aria-label="桌面端战术导航栏">
          <div className="hub-rail-brand">
            <span className="hub-rail-kicker">KILL TEAM · KT3E</span>
            <strong>杀戮小队战术终端</strong>
          </div>

          <nav className="hub-rail-nav" aria-label="主功能切换">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`hub-rail-nav-btn ${
                  activeHubTab === item.id ? 'active' : ''
                }`}
                aria-current={activeHubTab === item.id ? 'page' : undefined}
                onClick={() => switchHubTab(item.id)}
              >
                <span className="hub-rail-nav-icon">{renderNavIcon(item.id)}</span>
                <span className="hub-rail-nav-text">
                  <strong>{item.label}</strong>
                  <small>{item.en}</small>
                </span>
                {item.badge && (
                  <span className={`hub-rail-pip ${item.badgeTone ?? ''}`}>
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {/* Commander Rank & Career Summary Card at bottom of Left Rail */}
          <button
            id="desktop-rail-career-card"
            type="button"
            className="hub-rail-career-card"
            onClick={() => {
              sfx.playClick();
              setShowCareerModal(true);
            }}
            title="查看指挥官生涯统计、段位历程与跨端存档同步"
          >
            <div className="hub-rcc-head">
              <span
                className="hub-rcc-avatar"
                style={{ borderColor: commanderAvatar.borderColor }}
              >
                {commanderAvatarUrl ? (
                  <img
                    src={commanderAvatarUrl}
                    alt={commanderAvatar.name}
                    className="kt-chibi-img"
                  />
                ) : (
                  <span>KT</span>
                )}
              </span>
              <div className="hub-rcc-id">
                <strong>{profile.nickname}</strong>
                <span>
                  Lv.{profile.level} · {rankInfo.danLabel}
                </span>
              </div>
            </div>
            <div className="hub-rcc-stats">
              <div>
                <small>棋力分</small>
                <strong>{profile.stats.elo}</strong>
              </div>
              <div>
                <small>胜率</small>
                <strong>{winRate}%</strong>
              </div>
              <div>
                <small>金币</small>
                <strong className="gold">{profile.gold.toLocaleString()}</strong>
              </div>
            </div>
          </button>
        </aside>

        {/* CENTER / MAIN STAGE */}
        <main
          className={`hub-main-body ${
            activeHubTab === 'battle'
              ? 'camp-stage-mode'
              : activeHubTab === 'codex'
              ? 'codex-stage-mode'
              : 'panel-scroll-mode'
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

          {/* ==================== TAB 1: SQUADS, FIXED DECK LOADOUT, UNLOCK & SKINS ==================== */}
          {activeHubTab === 'squads' && (
            <div className="hub-panel-scroll-inner hub-panel-wide">
              <ArmoryAndShopPanel
                profile={profile}
                selectedRosterId={selectedRosterId}
                onSelectActiveRoster={handleSelectPlayerRosterSafe}
                onUpdateProfile={commitProfileUpdate}
                onInspectOperative={(template, roster) =>
                  setInspectTarget({ template, roster, equipment: playerEquipment })
                }
                onOpenRosterInLibrary={(rid) => openCodexTab('factions', rid)}
                initialSubTab={armoryInitialSubTab}
                sharedEquipment={playerEquipment}
                onSharedEquipmentChange={setPlayerEquipment}
                squadCustomByRoster={squadCustomByRoster}
                onSquadCustomChange={(rid, cfg) => {
                  setSquadCustomByRoster((prev) => ({ ...prev, [rid]: cfg }));
                }}
              />
            </div>
          )}

          {/* ==================== TAB 2: BATTLE (DEFAULT CALM TERMINAL STAGE) ==================== */}
          {activeHubTab === 'battle' && (
            <section
              className="hub-battle-workbench"
              aria-label="对战大厅与战备沙盘"
            >
              {/* GRID AREA: stage (Active Squad Header + Live CampDioramaCanvas) */}
              <div className="hub-battle-stage-pane">
                <div className="hub-battle-squad-header">
                  <div className="hub-bsh-left">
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

                    <img
                      src={activeEmblemUrl}
                      alt={activeFactionGroup.name}
                      className="kt-chibi-img hub-camp-emblem"
                    />

                    <div className="hub-bsh-copy">
                      <h2>当前出战：{stripLeadingEmojiNoise(playerRoster.name)}</h2>
                      <span>
                        {playerRoster.operatives.length} 名特工 · 已配 {totalSquadEp}/
                        {MAX_PERSONAL_EP} EP
                      </span>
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
                  </div>

                  <button
                    id="hub-adjust-loadout-link"
                    type="button"
                    className="hub-bsh-link"
                    onClick={() => jumpToSquads('recruit')}
                  >
                    调整配装 ▸
                  </button>
                </div>

                <div className="hub-camp-canvas-layer">
                  <CampDioramaCanvas
                    roster={playerRoster}
                    skinId={equippedPlayerSkinId}
                    pedestalId={profile.equippedCosmetics.pedestalId}
                    mapThemeId={profile.equippedCosmetics.mapThemeId}
                    uiTheme="glass"
                    selectedTemplateId={
                      campSelectedOpId ?? activeInspectorOp?.templateId ?? null
                    }
                    onSelectOperative={(tpl) => {
                      setCampSelectedOpId(tpl.templateId);
                      const isPhone =
                        typeof globalThis.innerWidth === 'number' &&
                        globalThis.innerWidth < 640;
                      if (isPhone) {
                        setInspectTarget({
                          template: tpl,
                          roster: playerRoster,
                          equipment: playerEquipment,
                        });
                      }
                    }}
                    onCycleRoster={handleCycleUnlockedOrPreviewRoster}
                  />
                </div>
              </div>

              {/* GRID AREA: launch (ONLY 2 Clean Launch Buttons) */}
              <div className="hub-battle-launch-bar" role="region" aria-label="对局启动控制台">
                <button
                  id="quick-play-launch-btn"
                  type="button"
                  className="hub-launch-primary-btn"
                  onClick={handleOpenPreGameRitual}
                >
                  <strong>开始对战</strong>
                  <small>
                    {KILLZONES.length} 战区 2D6 抽签 · 机密暗牌与主攻押注
                  </small>
                </button>

                <button
                  id="toggle-friend-pvp-btn"
                  type="button"
                  className="hub-launch-secondary-btn"
                  onClick={() => {
                    sfx.playClick();
                    setShowPreGameRitual(false);
                    setPvpStep('closed');
                    setShowFriendDrawer(true);
                  }}
                >
                  <strong>好友 / 自定义对局</strong>
                  <small>房号联机 · 同屏热座 · 专项演练</small>
                </button>
              </div>

              {/* GRID AREA: inspector (Hidden on Phone <=639px; Right 40% on Foldable; 360px Right Pane on Desktop >=1080px) */}
              <aside
                className="hub-battle-inspector-pane"
                aria-label="特工实时数据卡面板"
              >
                <div className="hub-inspector-head">
                  <div>
                    <span className="hub-terminal-kicker">SQUAD INSPECTOR</span>
                    <h3>{stripLeadingEmojiNoise(playerRoster.name)}</h3>
                  </div>
                  <button
                    type="button"
                    className="hub-inline-link-btn"
                    onClick={() => openCodexTab('factions', basePlayerRoster.id)}
                  >
                    团策与图鉴 ▸
                  </button>
                </div>

                {/* Squad Member Quick-Tabs */}
                <div
                  className="hub-inspector-op-tabs"
                  role="tablist"
                  aria-label="切换查看队内特工"
                >
                  {playerRoster.operatives.map((op) => {
                    const isActive =
                      activeInspectorOp?.templateId === op.templateId;
                    return (
                      <button
                        key={op.templateId}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        className={`hub-inspector-op-tab ${
                          isActive ? 'active' : ''
                        }`}
                        onClick={() => {
                          sfx.playClick();
                          setCampSelectedOpId(op.templateId);
                        }}
                      >
                        <img
                          src={getOperativeDataUrl(
                            op,
                            false,
                            equippedPlayerSkinId
                          )}
                          alt={op.shortName}
                          className="kt-chibi-img hub-iot-thumb"
                        />
                        <span>{stripLeadingEmojiNoise(op.shortName)}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Persistent killteam.cn-Style Compact Datacard */}
                <div className="hub-inspector-card-scroll">
                  {activeInspectorOp && (
                    <KtOperativeCard
                      key={activeInspectorOp.templateId}
                      template={activeInspectorOp}
                      factionLabel={stripLeadingEmojiNoise(playerRoster.name)}
                      skinId={equippedPlayerSkinId}
                    />
                  )}
                </div>
              </aside>
            </section>
          )}

          {/* ==================== TAB 3: TRIALS (BOOTCAMP & ENDGAME PUZZLES) ==================== */}
          {activeHubTab === 'trials' && (
            <div className="hub-panel-scroll-inner hub-panel-wide">
              <BootcampAndPuzzlesPanel
                profile={profile}
                onUpdateProfile={commitProfileUpdate}
                onLaunchBattleState={onStartBattleState}
              />
            </div>
          )}

          {/* ==================== TAB 4: CODEX (EMBEDDED MAPS, MISSIONS, DATACARDS & RULES APPENDIX) ==================== */}
          {activeHubTab === 'codex' && (
            <div className="hub-embedded-library-host">
              <TacticalLibraryModal
                key={`${libraryTab}-${libraryRosterId ?? basePlayerRoster.id}`}
                initialTab={libraryTab}
                initialKillzoneId={killzoneId}
                initialRosterId={libraryRosterId ?? basePlayerRoster.id}
                onSelectKillzoneForBattle={(pickedKzId) => {
                  setMapRollVal(undefined);
                  setKillzoneId(pickedKzId);
                  setManualMissionPick(true);
                  setActiveHubTab('battle');
                  setShowFriendDrawer(false);
                  setPvpStep('closed');
                  setShowPreGameRitual(true);
                }}
                onClose={() => switchHubTab('battle')}
              />
            </div>
          )}
        </main>
      </div>

      {/* ==================== MOBILE & FOLDABLE BOTTOM 4-TAB BAR (< 1080px) ==================== */}
      <nav className="hub-primary-tabs" aria-label="大厅主导航">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            id={`hub-tab-${item.id}`}
            type="button"
            className={`hub-primary-tab-btn ${
              activeHubTab === item.id ? 'active' : ''
            }`}
            aria-current={activeHubTab === item.id ? 'page' : undefined}
            onClick={() => switchHubTab(item.id)}
          >
            <span className="hub-tab-icon">{renderNavIcon(item.id)}</span>
            <span className="hub-tab-label">{item.label}</span>
            {item.badge && (
              <span className={`hub-tab-pip ${item.badgeTone ?? ''}`}>
                {item.badge}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* ==================== MODAL 1: STREAMLINED PRE-GAME TACTICAL RITUAL (局前战术准备幕) ==================== */}
      {showPreGameRitual && (
        <div
          className="hub-modal-backdrop"
          onClick={() => setShowPreGameRitual(false)}
        >
          <section
            id="pregame-tactical-ritual-modal"
            className="hub-terminal-modal hub-ritual-modal"
            role="dialog"
            aria-label="局前战术准备"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="hub-tm-header">
              <div>
                <span className="hub-terminal-kicker">PRE-GAME TACTICAL RITUAL</span>
                <h2>局前战术准备</h2>
                <p>
                  蓝方 {stripLeadingEmojiNoise(playerRoster.name)} ({totalSquadEp}/{MAX_PERSONAL_EP} EP) vs 红方{' '}
                  {stripLeadingEmojiNoise(enemyRoster.name)}
                </p>
              </div>
              <button
                type="button"
                className="hub-tm-close"
                onClick={() => setShowPreGameRitual(false)}
                aria-label="关闭局前战术准备"
              >
                ✕
              </button>
            </header>

            <div className="hub-tm-body">
              {/* Opponent & Clock Row */}
              <div className="hub-ritual-config-strip">
                <div className="hub-rc-block">
                  <span className="hub-rc-label">对手设定</span>
                  <div className="hub-seg-row">
                    <button
                      id="ritual-ai-recruit-btn"
                      type="button"
                      className={`hub-term-pill ${
                        aiDifficulty === 'recruit' ? 'active' : ''
                      }`}
                      onClick={() => {
                        sfx.playClick();
                        setAiDifficulty('recruit');
                      }}
                    >
                      段位 AI · 新兵
                    </button>
                    <button
                      id="ritual-ai-veteran-btn"
                      type="button"
                      className={`hub-term-pill ${
                        aiDifficulty === 'veteran' ? 'active' : ''
                      }`}
                      onClick={() => {
                        sfx.playClick();
                        setAiDifficulty('veteran');
                      }}
                    >
                      段位 AI · 老兵
                    </button>
                    <button
                      id="ritual-llm-config-btn"
                      type="button"
                      className={`hub-term-pill ${
                        llmConfig.enabled ? 'active-cyan' : ''
                      }`}
                      onClick={() => {
                        sfx.playClick();
                        setShowLlmModal(true);
                      }}
                    >
                      {llmConfig.enabled
                        ? `大模型 AI · ${llmConfig.model}`
                        : '自定义大模型 AI'}
                    </button>
                  </div>
                </div>

                <div className="hub-rc-block">
                  <span className="hub-rc-label">对弈棋钟</span>
                  <div className="hub-seg-row">
                    <button
                      type="button"
                      className={`hub-term-pill ${
                        clockPreset === 'unlimited' ? 'active' : ''
                      }`}
                      onClick={() => {
                        sfx.playClick();
                        setClockPreset('unlimited');
                      }}
                    >
                      无时限
                    </button>
                    <button
                      type="button"
                      className={`hub-term-pill ${
                        clockPreset === 'standard_60_180' ? 'active' : ''
                      }`}
                      onClick={() => {
                        sfx.playClick();
                        setClockPreset('standard_60_180');
                      }}
                    >
                      标准棋钟
                    </button>
                    <button
                      type="button"
                      className={`hub-term-pill ${
                        clockPreset === 'blitz_30_60' ? 'active' : ''
                      }`}
                      onClick={() => {
                        sfx.playClick();
                        setClockPreset('blitz_30_60');
                      }}
                    >
                      快棋
                    </button>
                  </div>
                </div>
              </div>

              <div className="hub-ritual-two-col">
                {/* STEP 1: Killzone & Crit Op 2D6 Roll Reveal */}
                <section className="hub-ritual-card">
                  <div className="hub-ritual-card-head">
                    <strong>第 1 步 · 战区与主任务揭晓</strong>
                    <button
                      id="roll-map-and-crit-btn"
                      type="button"
                      className="hub-btn-brass"
                      disabled={rollingMap || rollingCrit}
                      onClick={triggerRollBothMapAndCrit}
                    >
                      投骰重抽战区与任务
                    </button>
                  </div>

                  <div className="hub-ritual-dice-grid">
                    <div className="hub-ritual-die-box">
                      <div className="hub-rd-top">
                        <PixelD6Cube
                          value={mapRollVal}
                          variant={mapRollVal !== undefined ? 'blue' : 'unrolled'}
                          diceSkinId={profile.equippedCosmetics.vfxId}
                          isTumbling={rollingMap}
                          label={
                            mapRollVal !== undefined
                              ? `战区 ${mapRollVal}`
                              : manualMissionPick
                              ? '指定战区'
                              : '战区骰'
                          }
                        />
                        <div className="hub-rd-info">
                          <span className="hub-rd-kicker">
                            杀戮区（全 {KILLZONES.length} 图）
                          </span>
                          <h4>{stripLeadingEmojiNoise(activeKillzone.name)}</h4>
                          <p>{activeKillzone.subtitle}</p>
                        </div>
                      </div>

                      {isArmageddonMapId(activeKillzone.id) && (
                        <div className="hub-ag-submap-row">
                          <span>哈米吉多顿布局：</span>
                          {ARMAGEDDON_MAP_IDS.map((agId, idx) => (
                            <button
                              key={agId}
                              type="button"
                              className={`hub-tiny-pill ${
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

                      <div className="hub-ritual-map-preview">
                        <KillzonePreviewSvg
                          killzone={activeKillzone}
                          compact
                          showLegend={false}
                        />
                      </div>
                    </div>

                    <div className="hub-ritual-die-box">
                      <div className="hub-rd-top">
                        <PixelD6Cube
                          value={critRollVal}
                          variant={critRollVal !== undefined ? 'crit' : 'unrolled'}
                          diceSkinId={profile.equippedCosmetics.vfxId}
                          isTumbling={rollingCrit}
                          label={
                            critRollVal !== undefined
                              ? `主任务 ${critRollVal}`
                              : manualMissionPick
                              ? '指定任务'
                              : '任务骰'
                          }
                        />
                        <div className="hub-rd-info">
                          <span className="hub-rd-kicker">主要任务 (Crit Op)</span>
                          <h4>{stripLeadingEmojiNoise(activeCritOp.name)}</h4>
                          <p>{activeCritOp.shortRule}</p>
                        </div>
                      </div>
                      <div className="hub-rd-single-rolls">
                        <button
                          id="roll-killzone-btn"
                          type="button"
                          className="hub-btn-subtle"
                          disabled={rollingMap}
                          onClick={triggerRollKillzone}
                        >
                          单投战区骰
                        </button>
                        <button
                          id="roll-critop-btn"
                          type="button"
                          className="hub-btn-subtle"
                          disabled={rollingCrit}
                          onClick={triggerRollCritOp}
                        >
                          单投主任务骰
                        </button>
                      </div>
                    </div>
                  </div>
                </section>

                {/* STEP 2: Tac Op, Secret Primary Bet & Optional 4EP Shared Equipment Tweak */}
                <section className="hub-ritual-card">
                  <div className="hub-ritual-card-head">
                    <strong>第 2 步 · 机密暗牌与秘密主攻押注</strong>
                    <button
                      type="button"
                      className="hub-btn-subtle"
                      onClick={() => {
                        sfx.playClick();
                        setShowRitualEqTweak((v) => !v);
                      }}
                    >
                      {showRitualEqTweak
                        ? '收起通用军备'
                        : `微调 4EP 军备 (${totalSquadEp}/${MAX_PERSONAL_EP})`}
                    </button>
                  </div>

                  <div className="hub-ritual-tac-grid">
                    {availableTacOps.map((to) => (
                      <button
                        key={to.id}
                        id={`ritual-tacop-${to.id}`}
                        type="button"
                        className={`hub-ritual-tac-card ${
                          activeTacOp.id === to.id ? 'active' : ''
                        }`}
                        onClick={() => {
                          sfx.playClick();
                          setSelectedTacOpId(to.id);
                        }}
                      >
                        <div className="hub-rtac-top">
                          <span className="hub-rtac-arch">{to.archetypeName}</span>
                          {to.id === recommendedTacOpId && (
                            <span className="hub-rtac-rec">推荐</span>
                          )}
                        </div>
                        <strong>{stripLeadingEmojiNoise(to.name)}</strong>
                        <p>{to.scoringDesc}</p>
                      </button>
                    ))}
                  </div>

                  <div className="hub-ritual-primary-bet">
                    <span className="hub-rc-label">
                      秘密主攻押注（终局该项分值 +50%，最高额外 +3 VP）
                    </span>
                    <div className="hub-seg-row">
                      {(
                        [
                          ['crit', '主要任务 (Crit Op)'],
                          ['tac', '机密暗牌 (Tac Op)'],
                          ['kill', '歼灭计分 (Kill Op)'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          id={`ritual-primary-${val}`}
                          type="button"
                          className={`hub-term-pill ${
                            primaryOp === val ? 'active' : ''
                          }`}
                          onClick={() => {
                            sfx.playClick();
                            setPrimaryOp(val);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {showRitualEqTweak && (
                    <div className="hub-ritual-eq-drawer">
                      <div className="hub-shared-eq-head">
                        <strong>快捷调整全队通用军备（1 EP / 件）</strong>
                        <span>
                          已占 {totalSquadEp}/{MAX_PERSONAL_EP} EP
                        </span>
                      </div>
                      <div className="hub-ritual-eq-chips">
                        {EQUIPMENT_CARDS.map((eq) => {
                          const active = playerEquipment.includes(eq.id);
                          const disabled =
                            !active && totalSquadEp + 1 > MAX_PERSONAL_EP;
                          return (
                            <button
                              key={eq.id}
                              type="button"
                              disabled={disabled}
                              className={`hub-tiny-pill ${active ? 'active' : ''}`}
                              onClick={() => toggleUniversalEquipment(eq.id)}
                              title={getEquipmentRichMeta(eq.id).howToUse || eq.summary}
                            >
                              {stripLeadingEmojiNoise(eq.name)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              </div>
            </div>

            <footer className="hub-tm-footer">
              <div className="hub-tm-footer-meta">
                <span>{stripLeadingEmojiNoise(activeKillzone.name)}</span>
                <span>·</span>
                <span>{stripLeadingEmojiNoise(activeCritOp.name)}</span>
                <span>·</span>
                <span>{stripLeadingEmojiNoise(activeTacOp.name)}</span>
              </div>
              <button
                id="confirm-squad-launch-btn"
                type="button"
                className="hub-launch-primary-btn hub-ritual-confirm-btn"
                onClick={handleLaunchBattle}
              >
                确认战术方案 · 进入战场部署 ▸
              </button>
            </footer>
          </section>
        </div>
      )}

      {/* ==================== MODAL 2: FRIEND / CUSTOM MATCH HUB (好友 / 自定义对局) ==================== */}
      {showFriendDrawer && (
        <div
          className="hub-modal-backdrop"
          onClick={() => setShowFriendDrawer(false)}
        >
          <section
            id="friend-pvp-drawer"
            className="hub-terminal-modal hub-custom-modal"
            role="dialog"
            aria-label="好友与自定义对局"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="hub-tm-header">
              <div>
                <span className="hub-terminal-kicker">CUSTOM &amp; MULTIPLAYER</span>
                <h2>好友 / 自定义对局</h2>
                <p>4 位房号联机约战 · 同屏双人热座 · 指定全 {KILLZONES.length} 战区与对手演练</p>
              </div>
              <button
                type="button"
                className="hub-tm-close"
                onClick={() => setShowFriendDrawer(false)}
                aria-label="关闭自定义对局"
              >
                ✕
              </button>
            </header>

            <div className="hub-custom-tabs" role="tablist" aria-label="自定义对局模式">
              <button
                id="custom-tab-room"
                type="button"
                role="tab"
                aria-selected={customModalTab === 'room'}
                className={`hub-aw-mode-btn ${
                  customModalTab === 'room' ? 'active' : ''
                }`}
                onClick={() => {
                  sfx.playClick();
                  setCustomModalTab('room');
                }}
              >
                4 位房号联机
              </button>
              <button
                id="custom-tab-hotseat"
                type="button"
                role="tab"
                aria-selected={customModalTab === 'hotseat'}
                className={`hub-aw-mode-btn ${
                  customModalTab === 'hotseat' ? 'active' : ''
                }`}
                onClick={() => {
                  sfx.playClick();
                  setCustomModalTab('hotseat');
                }}
              >
                同屏双人热座
              </button>
              <button
                id="custom-tab-practice"
                type="button"
                role="tab"
                aria-selected={customModalTab === 'practice'}
                className={`hub-aw-mode-btn ${
                  customModalTab === 'practice' ? 'active' : ''
                }`}
                onClick={() => {
                  sfx.playClick();
                  setCustomModalTab('practice');
                }}
              >
                指定地图与对手演练
              </button>
            </div>

            <div className="hub-tm-body">
              {/* SUB-VIEW 1: 4-Digit Room Invite PVP */}
              {customModalTab === 'room' && (
                <div className="hub-custom-section">
                  <div className="hub-custom-card">
                    <h3>创建约战房间</h3>
                    <p>
                      以当前出战小队【{stripLeadingEmojiNoise(playerRoster.name)}】作为蓝方房主生成 4 位房间号，转发给好友即可同步进入战区对弈。
                    </p>
                    <div className="hub-room-inline-row">
                      <button
                        id="create-room-btn"
                        type="button"
                        className="hub-btn-gold"
                        onClick={handleCreateRoom}
                      >
                        创建房间
                      </button>
                      {roomHostCode && (
                        <>
                          <span className="hub-room-code-pill">
                            房号 {roomHostCode}
                          </span>
                          <button
                            id="share-room-invite-btn"
                            type="button"
                            className="hub-btn-brass"
                            onClick={handleShareRoomCode}
                          >
                            复制邀请 / 转发微信
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="hub-custom-card">
                    <h3>输入房号加入</h3>
                    <p>输入房主提供的 4 位数字房号，以当前小队作为红方入座。</p>
                    <div className="hub-room-inline-row">
                      <input
                        id="join-room-input"
                        type="text"
                        maxLength={4}
                        placeholder="输入 4 位数字房间号"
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
                        加入房间
                      </button>
                    </div>
                  </div>

                  {roomStatusMsg && (
                    <div className="hub-room-status-text">{roomStatusMsg}</div>
                  )}
                </div>
              )}

              {/* SUB-VIEW 2: Same-Screen 2P Hotseat */}
              {customModalTab === 'hotseat' && (
                <div className="hub-custom-section">
                  <div className="hub-custom-card">
                    <h3>同屏双人盲选（热座模式）</h3>
                    <p>
                      还原桌面杀戮小队双人盲选流程：先由 1P 蓝方私密配置小队、4EP 军备、机密暗牌与主攻押注，经防窥交接幕递交设备给 2P 红方完成配置后，同时亮阵并投掷 2D6 抽取战区与主任务。
                    </p>
                    <div className="hub-room-inline-row">
                      <button
                        id="lobby-hotseat-pvp-btn"
                        type="button"
                        className="hub-btn-gold"
                        onClick={() => {
                          sfx.playClick();
                          setShowFriendDrawer(false);
                          setMode('pvp');
                          setIsRankedMatch(false);
                          setMobilePvpTab('team');
                          setPvpStep('pvp_p1');
                        }}
                      >
                        启动同屏双人盲选 ▸
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* SUB-VIEW 3: Targeted Map, Crit Op & Enemy Squad Practice */}
              {customModalTab === 'practice' && (
                <div className="hub-custom-section">
                  <div className="hub-custom-card">
                    <div className="hub-shared-eq-head">
                      <strong>1. 指定杀戮区战区（全 {KILLZONES.length} 图，含哈米吉多顿 M1–M6）</strong>
                      <span>{stripLeadingEmojiNoise(activeKillzone.name)}</span>
                    </div>
                    <div className="hub-practice-map-layout">
                      <div className="hub-kz-grid">
                        {KILLZONES.map((kz) => (
                          <button
                            key={kz.id}
                            id={`select-killzone-${kz.id}`}
                            type="button"
                            className={`hub-practice-tile ${
                              killzoneId === kz.id ? 'active' : ''
                            }`}
                            onClick={() => {
                              sfx.playClick();
                              setMapRollVal(undefined);
                              setKillzoneId(kz.id);
                              setManualMissionPick(true);
                            }}
                          >
                            <small>{getKillzoneDiceBadge(kz.id)}</small>
                            <strong>{stripLeadingEmojiNoise(kz.name)}</strong>
                          </button>
                        ))}
                      </div>
                      <div className="hub-practice-svg-wrap">
                        <KillzonePreviewSvg
                          killzone={activeKillzone}
                          compact
                          showLegend={false}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="hub-custom-card">
                    <div className="hub-shared-eq-head">
                      <strong>2. 指定主要任务卡（Crit Op）</strong>
                      <span>{stripLeadingEmojiNoise(activeCritOp.name)}</span>
                    </div>
                    <div className="hub-practice-chips">
                      {CRIT_OPS.map((co) => (
                        <button
                          key={co.id}
                          id={`select-critop-${co.id}`}
                          type="button"
                          className={`hub-practice-tile ${
                            critOpId === co.id ? 'active' : ''
                          }`}
                          onClick={() => {
                            sfx.playClick();
                            setCritRollVal(undefined);
                            setCritOpId(co.id);
                            setManualMissionPick(true);
                          }}
                        >
                          <small>{getCritOpDiceBadge(co.id)}</small>
                          <strong>{stripLeadingEmojiNoise(co.name)}</strong>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="hub-custom-card">
                    <div className="hub-shared-eq-head">
                      <strong>3. 指定演练敌方杀戮小队（全 {ALL_ROSTERS.length} 队可选）</strong>
                      <span>{stripLeadingEmojiNoise(enemyRoster.name)}</span>
                    </div>
                    <div className="hub-practice-chips">
                      {ALL_ROSTERS.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          className={`hub-tiny-pill ${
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
                          {stripLeadingEmojiNoise(r.name)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="hub-custom-footer-row">
                    <button
                      id="practice-enter-ritual-btn"
                      type="button"
                      className="hub-launch-primary-btn"
                      onClick={() => {
                        sfx.playClick();
                        setMode('pve');
                        setIsRankedMatch(false);
                        setManualMissionPick(true);
                        setShowFriendDrawer(false);
                        setShowPreGameRitual(true);
                      }}
                    >
                      进入局前战术准备 ▸
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ==================== MODAL 3: HOTSEAT 2P BLIND SETUP WIZARD ==================== */}
      {pvpStep !== 'closed' && (
        <div className="hub-modal-backdrop" onClick={() => setPvpStep('closed')}>
          <section
            id="hotseat-pvp-wizard"
            className="hub-terminal-modal hub-pvp-wizard-modal"
            role="dialog"
            aria-label="同屏双人盲选配置"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="hub-tm-header">
              <div>
                <span className="hub-terminal-kicker">HOTSEAT BLIND SETUP</span>
                <h2>
                  {pvpStep === 'pvp_p1'
                    ? '第 1 / 3 步 · 1P 蓝方私密配置'
                    : pvpStep === 'pvp_handover'
                    ? '设备防窥交接'
                    : pvpStep === 'pvp_p2'
                    ? '第 2 / 3 步 · 2P 红方私密配置'
                    : '第 3 / 3 步 · 双方亮阵与 2D6 抽签'}
                </h2>
              </div>
              <button
                type="button"
                className="hub-tm-close"
                onClick={() => {
                  setMode('pve');
                  setPvpStep('closed');
                }}
                aria-label="退出同屏双人配置"
              >
                ✕
              </button>
            </header>

            <div className="hub-tm-body">
              {(pvpStep === 'pvp_p1' || pvpStep === 'pvp_p2') && (
                <>
                  <div
                    className={`hub-pvp-banner ${
                      isEditingEnemy ? 'red' : 'blue'
                    }`}
                  >
                    <strong>
                      {isEditingEnemy
                        ? '1P 蓝方配置已封存。请 2P 红方独立完成选队、4EP 配装与机密暗牌选择。'
                        : '请勿让 2P 红方看屏。请 1P 蓝方独立完成选队、4EP 配装与机密暗牌选择。'}
                    </strong>
                  </div>

                  <div className="hub-pvp-mobile-tabs">
                    <button
                      type="button"
                      className={`hub-aw-mode-btn ${
                        mobilePvpTab === 'team' ? 'active' : ''
                      }`}
                      onClick={() => setMobilePvpTab('team')}
                    >
                      1. 选择{isEditingEnemy ? '2P红方' : '1P蓝方'}小队
                    </button>
                    <button
                      type="button"
                      className={`hub-aw-mode-btn ${
                        mobilePvpTab === 'loadout' ? 'active' : ''
                      }`}
                      onClick={() => setMobilePvpTab('loadout')}
                    >
                      2. 配装与暗牌 ({curTotalEp}/{MAX_PERSONAL_EP}EP)
                    </button>
                  </div>

                  <div className="hub-pvp-split">
                    <div
                      className={`hub-pvp-col ${
                        mobilePvpTab === 'team' ? 'mob-show' : 'mob-hide'
                      }`}
                    >
                      <div className="hub-pvp-faction-list">
                        {FACTION_GROUPS.map((group) => {
                          const isSelected = curFactionId === group.id;
                          const repOp = group.rosters[0].operatives[0];
                          return (
                            <div
                              key={group.id}
                              className={`hub-pvp-faction-card ${
                                isSelected ? 'selected' : ''
                              }`}
                              onClick={() => handleSelectFactionGroup(group)}
                            >
                              <img
                                src={getFactionEmblemDataUrl(
                                  group.emblemType,
                                  group.bannerColor
                                )}
                                alt={group.name}
                                className="kt-chibi-img hub-rli-emblem"
                              />
                              <div className="hub-pvp-fc-info">
                                <strong>{group.name}</strong>
                                <small>{group.tagline}</small>
                                {group.rosters.length > 1 && isSelected && (
                                  <div
                                    className="hub-pvp-variants"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {group.rosters.map((r) => (
                                      <button
                                        key={r.id}
                                        type="button"
                                        className={`hub-tiny-pill ${
                                          curRosterId === r.id ? 'active' : ''
                                        }`}
                                        onClick={() => {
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
                                        {stripLeadingEmojiNoise(r.name)}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                              <img
                                src={getFactionHeroDataUrl(group.id, repOp)}
                                alt={repOp.name}
                                className="kt-chibi-img hub-pvp-hero-thumb"
                              />
                            </div>
                          );
                        })}
                      </div>

                      {curCustomRoster.subOptions &&
                        curCustomRoster.subOptions.length > 0 && (
                          <div className="hub-custom-card">
                            <strong>
                              {stripLeadingEmojiNoise(
                                curCustomRoster.subOptionsTitle || '阵营教条'
                              )}
                            </strong>
                            <div className="hub-seg-row">
                              {curCustomRoster.subOptions.map((opt) => {
                                const mapRef = isEditingEnemy
                                  ? enemySubOptionByRoster
                                  : playerSubOptionByRoster;
                                const chosenId =
                                  mapRef[curCustomRoster.id] ??
                                  curCustomRoster.subOptions?.[0]?.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    className={`hub-term-pill ${
                                      chosenId === opt.id ? 'active' : ''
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
                                    {stripLeadingEmojiNoise(opt.name)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                    </div>

                    <div
                      className={`hub-pvp-col ${
                        mobilePvpTab === 'loadout' ? 'mob-show' : 'mob-hide'
                      }`}
                    >
                      <div className="hub-custom-card">
                        <div className="hub-shared-eq-head">
                          <strong>通用军备（已占 {curTotalEp}/{MAX_PERSONAL_EP} EP）</strong>
                        </div>
                        <div className="hub-ritual-eq-chips">
                          {EQUIPMENT_CARDS.map((eq) => {
                            const active = curEquipment.includes(eq.id);
                            const disabled =
                              !active && curTotalEp + 1 > MAX_PERSONAL_EP;
                            return (
                              <button
                                key={eq.id}
                                type="button"
                                disabled={disabled}
                                className={`hub-tiny-pill ${active ? 'active' : ''}`}
                                onClick={() => toggleUniversalEquipment(eq.id)}
                              >
                                {stripLeadingEmojiNoise(eq.name)}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="hub-pvp-ops-list">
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
                          const wgTags = getOperativeWargearTags(custOp);

                          return (
                            <div
                              key={origOp.templateId}
                              className="hub-preset-op-card"
                            >
                              <div className="hub-preset-op-head">
                                <div className="hub-preset-op-id">
                                  <img
                                    src={getOperativeDataUrl(
                                      custOp,
                                      false,
                                      isEditingEnemy
                                        ? DEFAULT_SKIN_ID
                                        : equippedPlayerSkinId
                                    )}
                                    alt={custOp.shortName}
                                    className="kt-chibi-img hub-preset-avatar"
                                  />
                                  <div>
                                    <strong>
                                      {stripLeadingEmojiNoise(custOp.name)}
                                    </strong>
                                    <small>
                                      {wgTags.length > 0
                                        ? wgTags.join(' · ')
                                        : `耐伤 ${custOp.wounds} · APL ${custOp.apl}`}
                                    </small>
                                  </div>
                                </div>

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

                              {weaponOptions.length > 1 && (
                                <div className="hub-preset-pills">
                                  {weaponOptions.map((wOpt) => (
                                    <button
                                      key={wOpt.id}
                                      type="button"
                                      className={`hub-tiny-pill ${
                                        selectedWepOpt === wOpt.id ? 'active' : ''
                                      }`}
                                      onClick={() =>
                                        handleSelectWeaponOption(
                                          origOp.templateId,
                                          wOpt.id
                                        )
                                      }
                                    >
                                      {stripLeadingEmojiNoise(wOpt.label)}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {availableGear.length > 0 && (
                                <div className="hub-preset-pills">
                                  {availableGear.map((gItem) => {
                                    const isOn = equippedIds.includes(gItem.id);
                                    const cantAfford =
                                      !isOn &&
                                      (curTotalEp + gItem.epCost >
                                        MAX_PERSONAL_EP ||
                                        equippedIds.length >= 2);
                                    return (
                                      <button
                                        key={gItem.id}
                                        type="button"
                                        disabled={cantAfford}
                                        className={`hub-tiny-pill ${
                                          isOn ? 'active' : ''
                                        }`}
                                        onClick={() =>
                                          handleTogglePersonalGear(
                                            origOp.templateId,
                                            gItem.id
                                          )
                                        }
                                      >
                                        {stripLeadingEmojiNoise(gItem.name)} (
                                        {gItem.epCost}EP)
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="hub-custom-card">
                        <strong>私密暗牌与主攻押注</strong>
                        <div className="hub-ritual-tac-grid">
                          {curAvailableTacOps.map((to) => (
                            <button
                              key={to.id}
                              type="button"
                              className={`hub-ritual-tac-card ${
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
                              <div className="hub-rtac-top">
                                <span className="hub-rtac-arch">
                                  {to.archetypeName}
                                </span>
                              </div>
                              <strong>{stripLeadingEmojiNoise(to.name)}</strong>
                              <p>{to.scoringDesc}</p>
                            </button>
                          ))}
                        </div>
                        <div className="hub-seg-row" style={{ marginTop: 8 }}>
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
                              className={`hub-term-pill ${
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
                  </div>
                </>
              )}

              {pvpStep === 'pvp_handover' && (
                <div className="hub-pvp-handover-box">
                  <span className="hub-terminal-kicker">PASS &amp; PLAY SHIELD</span>
                  <h3>1P 蓝方配置与暗牌已加密封存</h3>
                  <p>请现在将设备递交给 2P 红方指挥官，由红方独立完成选队与暗牌配置。</p>
                  <div className="hub-room-inline-row">
                    <button
                      id="unlock-pvp-p2-btn"
                      type="button"
                      className="hub-launch-primary-btn"
                      onClick={() => {
                        sfx.playClick();
                        setMobilePvpTab('team');
                        setPvpStep('pvp_p2');
                      }}
                    >
                      我是 2P 红方指挥官 · 开始红方配置 ▸
                    </button>
                    <button
                      type="button"
                      className="hub-btn-subtle"
                      onClick={() => {
                        sfx.playClick();
                        setMode('pve');
                        setPvpStep('closed');
                      }}
                    >
                      取消热座
                    </button>
                  </div>
                </div>
              )}

              {pvpStep === 'pvp_reveal' && (
                <div className="hub-custom-section">
                  <div className="hub-pvp-banner blue">
                    <strong>
                      双方明牌阵容已揭晓：蓝方 {stripLeadingEmojiNoise(playerRoster.name)} ({totalSquadEp} EP) vs 红方{' '}
                      {stripLeadingEmojiNoise(customizedEnemyRoster.name)} ({enemyTotalSquadEp} EP)，双方暗牌继续保密。
                    </strong>
                  </div>

                  <div className="hub-ritual-card">
                    <div className="hub-ritual-card-head">
                      <strong>2D6 抽取杀戮区战区与主任务</strong>
                      <button
                        type="button"
                        className="hub-btn-brass"
                        disabled={rollingMap || rollingCrit}
                        onClick={triggerRollBothMapAndCrit}
                      >
                        投骰重抽战区与任务
                      </button>
                    </div>
                    <div className="hub-ritual-dice-grid">
                      <div className="hub-ritual-die-box">
                        <h4>{stripLeadingEmojiNoise(activeKillzone.name)}</h4>
                        <p>{activeKillzone.subtitle}</p>
                        <div className="hub-ritual-map-preview">
                          <KillzonePreviewSvg
                            killzone={activeKillzone}
                            compact
                            showLegend={false}
                          />
                        </div>
                      </div>
                      <div className="hub-ritual-die-box">
                        <h4>{stripLeadingEmojiNoise(activeCritOp.name)}</h4>
                        <p>{activeCritOp.shortRule}</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {pvpStep !== 'pvp_handover' && (
              <footer className="hub-tm-footer">
                <div className="hub-tm-footer-meta">
                  <span>同屏双人盲选</span>
                </div>
                {pvpStep === 'pvp_p1' ? (
                  <button
                    id="go-pvp-handover-btn"
                    type="button"
                    className="hub-launch-primary-btn hub-ritual-confirm-btn"
                    onClick={() => {
                      sfx.playStormOrBuff();
                      setPvpStep('pvp_handover');
                    }}
                  >
                    锁定 1P 蓝方 · 递交设备给 2P ▸
                  </button>
                ) : pvpStep === 'pvp_p2' ? (
                  <button
                    id="lock-pvp-p2-go-step3-btn"
                    type="button"
                    className="hub-launch-primary-btn hub-ritual-confirm-btn"
                    onClick={() => {
                      sfx.playStormOrBuff();
                      setPvpStep('pvp_reveal');
                      triggerRollBothMapAndCrit();
                    }}
                  >
                    锁定 2P 红方 · 双方亮阵抽签 ▸
                  </button>
                ) : (
                  <button
                    type="button"
                    className="hub-launch-primary-btn hub-ritual-confirm-btn"
                    onClick={handleLaunchBattle}
                  >
                    双方确认方案 · 进入交替部署 ▸
                  </button>
                )}
              </footer>
            )}
          </section>
        </div>
      )}

      {/* ==================== MODAL 4: COMMANDER CAREER & CLOUD SYNC ==================== */}
      {showCareerModal && (
        <div
          className="hub-modal-backdrop"
          onClick={() => setShowCareerModal(false)}
        >
          <section
            id="commander-career-modal"
            className="hub-terminal-modal hub-career-modal"
            role="dialog"
            aria-label="指挥官生涯与存档同步"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="hub-tm-header">
              <div>
                <span className="hub-terminal-kicker">COMMANDER DOSSIER</span>
                <h2>指挥官生涯与跨端存档</h2>
              </div>
              <button
                type="button"
                className="hub-tm-close"
                onClick={() => setShowCareerModal(false)}
                aria-label="关闭指挥官生涯"
              >
                ✕
              </button>
            </header>
            <div className="hub-tm-body">
              <CommanderCareerPanel
                profile={profile}
                onOpenAuthModal={() => {
                  setShowCareerModal(false);
                  setShowAuthModal(true);
                }}
                onOpenLibrary={(tab) => openCodexTab(tab ?? 'maps')}
                onJumpToArmory={() => jumpToSquads('recruit')}
              />
            </div>
          </section>
        </div>
      )}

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

      {showLlmModal && (
        <LlmAiConfigModal
          onSave={(cfg) => setLlmConfig(cfg)}
          onClose={() => setShowLlmModal(false)}
        />
      )}
    </div>
  );
};
