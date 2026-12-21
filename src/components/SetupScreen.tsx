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
  SquadCustomConfig,
  TacOpCard,
  TeamSide,
} from '../types/game';
import {
  ALL_ROSTERS,
  FACTION_GROUPS,
  ROSTER_PLAGUE_MARINES,
  ROSTER_WOLF_SCOUTS,
} from '../data/factions';
import {
  EQUIPMENT_CARDS,
  getEquipmentRichMeta,
  getOperativeWargearTags,
} from '../data/equipment';
import {
  MAX_PERSONAL_EP,
  ARMAGEDDON_MAP_IDS,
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
  ENDGAME_PUZZLES,
  getRankInfoFromElo,
  loadCommanderProfile,
} from '../data/matchmaking';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import { rollD6 } from '../engine/combat';
import { createInitialGameState } from '../engine/gameLogic';
import { sfx } from '../engine/sfx';
import {
  getFactionEmblemDataUrl,
  getFactionHeroDataUrl,
  getOperativeDataUrl,
} from '../renderer/pixelSprites';
import { WingedSkullCrest } from './ImperialCrests';
import { PixelD6Cube } from './PixelDiceRoller';
import { OperativeDetailModal } from './OperativeDetailModal';
import { CodexModal } from './CardsAndCodexModal';
import { KillzonePreviewSvg } from './KillzonePreviewSvg';
import {
  TacticalLibraryModal,
  type TacticalLibraryTab,
} from './TacticalLibraryModal';
import { LlmAiConfigModal } from './LlmAiConfigModal';

interface SetupScreenProps {
  onStartBattleState: (initialState: GameState) => void;
}

type SetupWizardStep =
  | 'lobby'
  | 'squad'
  | 'pvp_handover'
  | 'pvp_p2'
  | 'mission';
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

export const SetupScreen: React.FC<SetupScreenProps> = ({ onStartBattleState }) => {
  // Mini-Program Chess/Go Competitive Flow:
  // - PVE / Online Room: Lobby -> Step 1 Squad -> Step 2 Mission Roll & Tac Op
  // - Hotseat 2P (pvp): Lobby -> Step 1 (1P Blue Private) -> Handover Curtain -> Step 2 (2P Red Private) -> Step 3 Simultaneous Squad Reveal & Mission Roll!
  const [setupStep, setSetupStep] = useState<SetupWizardStep>('lobby');
  const [profile] = useState(() => loadCommanderProfile());
  const rankInfo = useMemo(() => getRankInfoFromElo(profile.elo), [profile.elo]);

  const [mode, setMode] = useState<GameMode>('pve');
  const [isRankedMatch, setIsRankedMatch] = useState<boolean>(true);
  const [clockPreset, setClockPreset] = useState<ClockPresetId>('standard_60_180');
  const activeClockConfig = CLOCK_PRESETS[clockPreset];
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>('veteran');
  const [coachMode, setCoachMode] = useState<boolean>(true);
  const [soundMuted, setSoundMuted] = useState<boolean>(sfx.muted);

  const [selectedFactionId, setSelectedFactionId] =
    useState<FactionGroup['id']>('space_wolves');
  const [selectedRosterId, setSelectedRosterId] =
    useState<RosterDefinition['id']>('sw_wolf_scouts');
  const [enemyFactionId, setEnemyFactionId] = useState<FactionGroup['id']>(
    ROSTER_PLAGUE_MARINES.factionId
  );
  const [enemyRosterId, setEnemyRosterId] = useState<RosterDefinition['id']>(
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

  // Tac Op & Secret Primary Bet (1P Blue & 2P Red each configure theirs privately in Hotseat PVP!)
  const [selectedTacOpId, setSelectedTacOpId] =
    useState<TacOpCard['id']>('stalk_target');
  const [enemyTacOpId, setEnemyTacOpId] =
    useState<TacOpCard['id']>('central_control');
  const [primaryOp, setPrimaryOp] = useState<PrimaryOpChoice>('crit');
  const [enemyPrimaryOp, setEnemyPrimaryOp] = useState<PrimaryOpChoice>('crit');

  // Unified 4 EP Kill Team Equipment Pool for 1P Blue AND 2P Red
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

  // Online Room PVP state
  const [roomHostCode, setRoomHostCode] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [roomStatusMsg, setRoomStatusMsg] = useState<string | null>(null);

  const [mobileStep1Tab, setMobileStep1Tab] = useState<'team' | 'loadout'>('team');
  const [inspectTemplate, setInspectTemplate] = useState<OperativeTemplate | null>(
    null
  );
  const [showCodex, setShowCodex] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showLlmModal, setShowLlmModal] = useState(false);
  const [libraryTab, setLibraryTab] = useState<TacticalLibraryTab>('maps');
  const [playerSubOptionByRoster, setPlayerSubOptionByRoster] = useState<
    Record<string, string>
  >({});
  const [enemySubOptionByRoster, setEnemySubOptionByRoster] = useState<
    Record<string, string>
  >({});

  const openLibrary = (tab: TacticalLibraryTab = 'maps') => {
    sfx.playClick();
    setLibraryTab(tab);
    setShowLibrary(true);
  };

  const isEditingEnemy = mode === 'pvp' && setupStep === 'pvp_p2';

  // ==================== 1P BLUE DERIVED ROSTER & EP ====================
  const basePlayerRoster = useMemo(
    () => ALL_ROSTERS.find((r) => r.id === selectedRosterId) || ALL_ROSTERS[0],
    [selectedRosterId]
  );

  const activeSquadCustom: SquadCustomConfig = useMemo(
    () => squadCustomByRoster[basePlayerRoster.id] ?? {},
    [squadCustomByRoster, basePlayerRoster.id]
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

  // Active Editing Bindings (seamlessly switches between 1P Blue in 'squad' and 2P Red in 'pvp_p2'!)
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
  const curFactionId = isEditingEnemy ? enemyFactionId : selectedFactionId;
  const curRosterId = isEditingEnemy ? enemyRosterId : selectedRosterId;
  const curAvailableTacOps = isEditingEnemy ? availableEnemyTacOps : availableTacOps;
  const curActiveTacOp = isEditingEnemy ? activeEnemyTacOp : activeTacOp;
  const curPrimaryOp = isEditingEnemy ? enemyPrimaryOp : primaryOp;

  // ==================== D6 ROLL MAP & CRIT OP HANDLERS ====================
  const triggerRollKillzone = () => {
    if (rollingMap) return;
    sfx.playDiceClatter(1);
    setRollingMap(true);
    const val = rollD6();
    window.setTimeout(() => {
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
    window.setTimeout(() => {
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
    window.setTimeout(() => {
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
    window.setTimeout(() => {
      setCritRollVal(cVal);
      setCritOpId(resolveCritOpFromD6(cVal));
      setRollingCrit(false);
    }, 460);
  };

  // ==================== UNIFIED 4 EP EQUIPMENT & LOADOUT HANDLERS (1P BLUE & 2P RED) ====================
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
      recUniversal = ['eq_smoke_grenade']; // 1 EP
      const breacha = ops.find((o) => o.templateId === 'ork_breacha') ?? ops[0];
      const rokkit = ops.find((o) => o.templateId === 'ork_rokkit') ?? ops[1];
      if (breacha) {
        nextCfg[breacha.templateId] = {
          personalGearIds: ['ork_dynamite'], // 2 EP
          initialOrder: 'conceal',
        };
      }
      if (rokkit) {
        nextCfg[rokkit.templateId] = {
          personalGearIds: ['ork_extra_choppa'], // 1 EP
          initialOrder: 'conceal',
        };
      }
    } else if (curBaseRoster.factionId === 'space_wolves') {
      recUniversal = ['eq_smoke_grenade', 'eq_purity_talisman']; // 2 EP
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
      recUniversal = ['eq_smoke_grenade', 'eq_purity_talisman']; // 2 EP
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

  const handleSelectFactionGroup = (group: FactionGroup) => {
    sfx.playClick();
    const firstRoster = group.rosters[0];
    const validTac = TAC_OPS.find((t) =>
      firstRoster.archetypes.includes(t.archetype)
    );

    if (isEditingEnemy) {
      setEnemyFactionId(group.id);
      setEnemyRosterId(firstRoster.id);
      if (validTac) setEnemyTacOpId(validTac.id);
      const savedSpent = getTotalSpentPersonalEp(
        firstRoster,
        enemySquadCustomByRoster[firstRoster.id] ?? {}
      );
      if (savedSpent + enemyEquipment.length > MAX_PERSONAL_EP) {
        setEnemyEquipment((prev) =>
          prev.slice(0, Math.max(0, MAX_PERSONAL_EP - savedSpent))
        );
      }
      return;
    }

    setSelectedFactionId(group.id);
    setSelectedRosterId(firstRoster.id);
    if (validTac) setSelectedTacOpId(validTac.id);
    // Only auto-rotate default AI opponent in PVE; in Hotseat PVP keep 2P Red independent for blind pick!
    if (mode !== 'pvp' && enemyRoster.factionId === group.id) {
      const alt = ALL_ROSTERS.find((r) => r.factionId !== group.id);
      if (alt) {
        setEnemyFactionId(alt.factionId);
        setEnemyRosterId(alt.id);
      }
    }
    const savedSpent = getTotalSpentPersonalEp(
      firstRoster,
      squadCustomByRoster[firstRoster.id] ?? {}
    );
    if (savedSpent + playerEquipment.length > MAX_PERSONAL_EP) {
      setPlayerEquipment((prev) =>
        prev.slice(0, Math.max(0, MAX_PERSONAL_EP - savedSpent))
      );
    }
  };

  // ==================== ONLINE PVP ROOM POLLING ====================
  useEffect(() => {
    if (!roomHostCode) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/rooms/${roomHostCode}`);
        const data = await res.json();
        if (data.ok && data.room) {
          if (data.room.gameState) {
            onStartBattleState({
              ...(data.room.gameState as GameState),
              mode: 'online_pvp',
              onlineRole: 'player',
              roomCode: roomHostCode,
              clockConfig: activeClockConfig,
              turnClockSeconds: activeClockConfig.stepSeconds,
            });
          } else if (data.room.status === 'playing' && data.room.guestMeta) {
            const gMeta = data.room.guestMeta as {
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

            const syncedState = {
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
              turnClockSeconds: activeClockConfig.stepSeconds,
            };

            await fetch(`/api/rooms/${roomHostCode}/state`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ gameState: syncedState }),
            });

            onStartBattleState(syncedState);
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 900);
    return () => clearInterval(interval);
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
    onStartBattleState,
  ]);

  const handleCreateRoom = async () => {
    sfx.playClick();
    setRoomStatusMsg('正在创建战术对弈房间...');
    try {
      const res = await fetch('/api/rooms/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostMeta: {
            rosterId: basePlayerRoster.id,
            killzoneId,
            critOpId,
          },
        }),
      });
      const data = await res.json();
      if (data.ok && data.room?.code) {
        setRoomHostCode(data.room.code);
        setRoomStatusMsg(
          `约战房间已开启！请把 4 位房间号【${data.room.code}】发给好友加入对弈。`
        );
      }
    } catch {
      setRoomStatusMsg('创建房间失败，当前离线单页版推荐使用「同屏双人对弈」或「段位排位」！');
    }
  };

  const handleJoinRoom = async () => {
    sfx.playClick();
    const clean = joinCodeInput.trim();
    if (!/^\d{4}$/.test(clean)) {
      setRoomStatusMsg('请输入有效的 4 位数字房间号！');
      return;
    }
    setRoomStatusMsg(`正在连接房间 ${clean}...`);
    try {
      const joinRes = await fetch(`/api/rooms/${clean}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guestMeta: {
            rosterId: basePlayerRoster.id,
            tacOpId: activeTacOp.id,
            primaryOp,
            equipment: playerEquipment,
            squadCustom: activeSquadCustom,
          },
        }),
      });
      const joinData = await joinRes.json();
      if (!joinData.ok) {
        setRoomStatusMsg(joinData.error || '房间不存在');
        return;
      }
      setRoomStatusMsg('已入座！正在等待房主同步杀戮区棋盘...');
      let tries = 0;
      const waitTimer = setInterval(async () => {
        tries++;
        const poll = await fetch(`/api/rooms/${clean}`);
        const pData = await poll.json();
        if (pData.ok && pData.room?.gameState) {
          clearInterval(waitTimer);
          const role: TeamSide = 'enemy';
          onStartBattleState({
            ...(pData.room.gameState as GameState),
            mode: 'online_pvp',
            onlineRole: role,
            roomCode: clean,
            clockConfig: activeClockConfig,
            turnClockSeconds: activeClockConfig.stepSeconds,
          });
        } else if (tries > 20) {
          clearInterval(waitTimer);
          setRoomStatusMsg('连接超时，请确认房主页面仍处于开启状态。');
        }
      }, 600);
    } catch {
      setRoomStatusMsg('加入房间失败。');
    }
  };

  const handleLaunch = (isTutorial = false) => {
    sfx.playStormOrBuff();
    if (isTutorial) {
      try {
        localStorage.removeItem('kt_tutorial_dismissed');
      } catch {
        // ignore storage restrictions
      }
      const initialState = createInitialGameState({
        mode: 'pve',
        aiDifficulty: 'recruit',
        coachMode: true,
        isTutorial: true,
        playerRoster: ROSTER_WOLF_SCOUTS,
        enemyRoster: ROSTER_PLAGUE_MARINES,
        killzone: KILLZONES[0],
        critOp: CRIT_OPS[0],
        playerTacOp: TAC_OPS[0],
        enemyTacOp: TAC_OPS[6],
        playerPrimaryOp: 'crit',
        enemyPrimaryOp: 'crit',
        playerEquipment: ['eq_smoke_grenade', 'eq_purity_talisman'],
        enemyEquipment: ['eq_frag_pack', 'eq_climbing_rope'],
        clockConfig: CLOCK_PRESETS.unlimited,
      });
      onStartBattleState(initialState);
      return;
    }

    let autoSpotlightFirstRun = false;
    if (mode === 'pve' && coachMode) {
      try {
        autoSpotlightFirstRun =
          localStorage.getItem('kt_tutorial_dismissed') !== '1';
      } catch {
        autoSpotlightFirstRun = true;
      }
    }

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
        playerRoster: basePlayerRoster,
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
        playerSubOptionId: playerSubOptionByRoster[basePlayerRoster.id],
        enemySubOptionId:
          mode === 'pvp' ? enemySubOptionByRoster[enemyRoster.id] : undefined,
        clockConfig: activeClockConfig,
      }),
      isRankedMatch: mode === 'pve' && isRankedMatch,
      turnClockSeconds: activeClockConfig.stepSeconds,
    };
    onStartBattleState(initialState);
  };

  return (
    <div className="setup-outer-shell">
      {/* ==================== GLOBAL TOP HEADER ==================== */}
      <header className="setup-topbar">
        <div className="setup-crest-row">
          {setupStep !== 'lobby' && (
            <button
              id="top-back-nav-btn"
              type="button"
              className="cream-rivet-btn step-back-rivet"
              onClick={() => {
                sfx.playClick();
                if (mode === 'pvp') {
                  // Never step directly backward into P1's secret configuration screen!
                  setSetupStep('lobby');
                } else {
                  setSetupStep(setupStep === 'mission' ? 'squad' : 'lobby');
                }
              }}
            >
              ‹ {mode === 'pvp' ? '返回对弈大厅 (退出盲选)' : setupStep === 'mission' ? '返回编队' : '对弈大厅'}
            </button>
          )}
          <WingedSkullCrest variant="skull" compact />
          <h1>
            {setupStep === 'lobby'
              ? '杀戮小队 · 战棋对弈大厅'
              : mode === 'pvp'
              ? setupStep === 'squad'
                ? '🔵 第 1 / 3 步 · 1P 蓝方私密配置（队伍 · 配装 · 机密暗牌 · 押注）'
                : setupStep === 'pvp_handover'
                ? '📱 设备交接防窥遮罩 · 请将手机交给 2P 红方'
                : setupStep === 'pvp_p2'
                ? '🔴 第 2 / 3 步 · 2P 红方私密配置（队伍 · 配装 · 机密暗牌 · 押注）'
                : '🎲 第 3 / 3 步 · 双方阵容同时揭晓 & Roll 战区地图任务'
              : setupStep === 'squad'
              ? '第 1 / 2 步 · 选择队伍与配装'
              : '第 2 / 2 步 · 战区抽签与机密卡'}
          </h1>
        </div>

        <div className="setup-mode-strip">
          <div className="kt-nav-pills">
            <button
              id="nav-lobby-btn"
              type="button"
              className={`mode-switch-btn ${setupStep === 'lobby' ? 'active' : ''}`}
              onClick={() => {
                sfx.playClick();
                setSetupStep('lobby');
              }}
            >
              🏛️ 对弈大厅
            </button>

            {mode === 'pvp' && setupStep !== 'lobby' ? (
              <>
                <span
                  className={`mode-switch-btn ${
                    setupStep === 'squad' ? 'active' : ''
                  }`}
                >
                  {setupStep === 'squad'
                    ? '🔵 1P 蓝方配置中'
                    : '🔵 1P 蓝方：🔒 已加密封存'}
                </span>
                <span
                  className={`mode-switch-btn ${
                    setupStep === 'pvp_handover' || setupStep === 'pvp_p2'
                      ? 'active'
                      : ''
                  }`}
                >
                  {setupStep === 'mission'
                    ? '🔴 2P 红方：🔒 已加密封存'
                    : setupStep === 'pvp_p2'
                    ? '🔴 2P 红方配置中'
                    : '🔴 2P 红方待配置'}
                </span>
                <span
                  className={`mode-switch-btn ${
                    setupStep === 'mission' ? 'active' : ''
                  }`}
                >
                  🎲 第3步：双方亮阵 & Roll地图
                </span>
              </>
            ) : (
              <>
                <button
                  id="nav-squad-btn"
                  type="button"
                  className={`mode-switch-btn ${setupStep === 'squad' ? 'active' : ''}`}
                  onClick={() => {
                    sfx.playClick();
                    setMode('pve');
                    setSetupStep('squad');
                  }}
                >
                  🛠️ 编队军备 ({playerRoster.badgeIcon} {totalSquadEp}/4EP)
                </button>
                <button
                  id="nav-mission-btn"
                  type="button"
                  className={`mode-switch-btn ${setupStep === 'mission' ? 'active' : ''}`}
                  onClick={() => {
                    sfx.playClick();
                    if (mode === 'pvp') setMode('pve');
                    setSetupStep('mission');
                  }}
                >
                  🎲 战区抽签开战
                </button>
              </>
            )}
          </div>

          <div className="setup-aux-btns">
            <button
              id="start-tutorial-btn"
              type="button"
              className="tutorial-quick-btn"
              onClick={() => handleLaunch(true)}
              title="3分钟手把手实战掌握战锤KT走位、风暴冲锋与拼刀"
            >
              🎓 新手教学关
            </button>
            <button
              type="button"
              className={`coach-toggle-btn ${coachMode ? 'on' : ''}`}
              onClick={() => setCoachMode((v) => !v)}
            >
              {coachMode ? '🧭 引导：开' : '🧭 引导：关'}
            </button>
            <button
              type="button"
              className="cream-rivet-btn subtle"
              onClick={() => {
                sfx.muted = !soundMuted;
                setSoundMuted(sfx.muted);
              }}
            >
              {soundMuted ? '🔇' : '🔊'}
            </button>
            <button
              id="open-llm-setup-btn"
              type="button"
              className="cream-rivet-btn subtle"
              onClick={() => {
                sfx.playClick();
                setShowLlmModal(true);
              }}
              title="接入 OpenAI 兼容低价模型 / 本地 Ollama 进行战术对弈"
            >
              🤖 AI 模型
            </button>
            <button
              id="open-library-setup-btn"
              type="button"
              className="cream-rivet-btn library-accent-btn"
              onClick={() => openLibrary('maps')}
            >
              📚 地图与战术馆
            </button>
            <button
              id="open-codex-setup-btn"
              type="button"
              className="cream-rivet-btn"
              onClick={() => setShowCodex(true)}
            >
              📖 规则速通 ▸
            </button>
          </div>
        </div>

        {/* Wizard Stepper: 3-Step Sequential Blind Flow in Hotseat PVP vs 2-Step Flow in PVE/Online */}
        {setupStep !== 'lobby' &&
          (mode === 'pvp' ? (
            <div className="kt-wizard-stepper">
              <div
                className={`kt-wiz-step ${
                  setupStep === 'squad' ? 'current' : 'done'
                }`}
              >
                <span className="wiz-num">
                  {setupStep === 'squad' ? '1' : '🔒'}
                </span>
                <span className="wiz-txt">
                  <strong>① 1P 蓝方独立盲选配置</strong>
                  <small>
                    {setupStep === 'squad'
                      ? '选队伍 · 配4EP军备 · 定机密卡与押注'
                      : '已加密封存（第3步揭晓编制，暗牌全程保密）'}
                  </small>
                </span>
              </div>

              <span className="wiz-arrow">▸</span>

              <div
                className={`kt-wiz-step ${
                  setupStep === 'pvp_handover' || setupStep === 'pvp_p2'
                    ? 'current'
                    : setupStep === 'mission'
                    ? 'done'
                    : 'upcoming'
                }`}
              >
                <span className="wiz-num">
                  {setupStep === 'mission' ? '🔒' : '2'}
                </span>
                <span className="wiz-txt">
                  <strong>② 递交手机 · 2P 红方独立盲选</strong>
                  <small>
                    {setupStep === 'mission'
                      ? '已加密封存（第3步揭晓编制，暗牌全程保密）'
                      : '防窥交接设备 · 红方独立选队配装与暗牌'}
                  </small>
                </span>
              </div>

              <span className="wiz-arrow">▸</span>

              <div
                className={`kt-wiz-step ${
                  setupStep === 'mission' ? 'current' : 'upcoming'
                }`}
              >
                <span className="wiz-num">3</span>
                <span className="wiz-txt">
                  <strong>③ 双方阵容同时公布 & Roll 地图任务</strong>
                  <small>同时亮出队伍配装 · 机密卡与押注全程保密</small>
                </span>
              </div>
            </div>
          ) : (
            <div className="kt-wizard-stepper">
              <button
                type="button"
                className={`kt-wiz-step ${setupStep === 'squad' ? 'current' : 'done'}`}
                onClick={() => {
                  sfx.playClick();
                  setSetupStep('squad');
                }}
              >
                <span className="wiz-num">{setupStep === 'squad' ? '1' : '✓'}</span>
                <span className="wiz-txt">
                  <strong>① 选择队伍与队员配装</strong>
                  <small>左选阵营 · 右上配队员 · 右下配装备</small>
                </span>
              </button>

              <span className="wiz-arrow">▸</span>

              <button
                type="button"
                className={`kt-wiz-step ${setupStep === 'mission' ? 'current' : ''}`}
                onClick={() => {
                  sfx.playClick();
                  setSetupStep('mission');
                }}
              >
                <span className="wiz-num">2</span>
                <span className="wiz-txt">
                  <strong>② Roll 地图/主任务 · 选机密卡</strong>
                  <small>双 D6 抽签 · 定棋钟与对手</small>
                </span>
              </button>

              <span className="wiz-arrow">▸</span>

              <div className="kt-wiz-step upcoming">
                <span className="wiz-num">3</span>
                <span className="wiz-txt">
                  <strong>③ 掩体部署 · 落子交火</strong>
                  <small>支持悔棋 / 形势胜率 / 读秒对弈</small>
                </span>
              </div>
            </div>
          ))}

        {(setupStep === 'squad' || setupStep === 'pvp_p2') && (
          <div className="setup-mobile-tabs">
            <button
              type="button"
              className={`mob-tab-btn ${mobileStep1Tab === 'team' ? 'active' : ''}`}
              onClick={() => setMobileStep1Tab('team')}
            >
              1. 选择{isEditingEnemy ? '2P红方' : mode === 'pvp' ? '1P蓝方' : ''}杀戮小队 ({curCustomRoster.badgeIcon})
            </button>
            <button
              type="button"
              className={`mob-tab-btn ${
                mobileStep1Tab === 'loadout' ? 'active' : ''
              }`}
              onClick={() => setMobileStep1Tab('loadout')}
            >
              2. 队员配装{mode === 'pvp' ? '与机密暗牌' : ''} ({curTotalEp}/4EP)
            </button>
          </div>
        )}
      </header>

      {/* ==================== VIEW 0: CHESS / GO MINI-PROGRAM COMPETITIVE LOBBY HUB ==================== */}
      {setupStep === 'lobby' && (
        <main className="lobby-hub-container">
          {/* 1. Commander Rank & Active Squad Card (like WeChat Chess Profile Banner) */}
          <section className="lobby-commander-banner">
            <div className="commander-rank-left">
              <div className="commander-avatar-wrap">
                <img
                  src={getFactionHeroDataUrl(
                    basePlayerRoster.factionId,
                    playerRoster.operatives[0]
                  )}
                  alt={playerRoster.name}
                  className="kt-chibi-img commander-hero-img"
                />
                <span
                  className="commander-dan-pill"
                  style={{ background: rankInfo.accentColor }}
                >
                  {rankInfo.badgeIcon} {rankInfo.danLabel}
                </span>
              </div>

              <div className="commander-meta">
                <div className="commander-title-row">
                  <h2>{rankInfo.title}</h2>
                  <span className="elo-score-badge">棋力积分 {profile.elo}</span>
                  {profile.winStreak >= 2 && (
                    <span className="streak-fire-badge">
                      🔥 {profile.winStreak} 连胜
                    </span>
                  )}
                </div>
                <div className="commander-stats-line">
                  <span>
                    对局战绩：{profile.wins} 胜 · {profile.losses} 负 ·{' '}
                    {profile.draws} 和
                  </span>
                  <span>
                    ｜ 残局通关：{profile.clearedPuzzles.length} /{' '}
                    {ENDGAME_PUZZLES.length} 关
                  </span>
                </div>
                <div className="elo-progress-bar">
                  <div
                    className="elo-progress-fill"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(
                          12,
                          ((profile.elo - 950) / (rankInfo.nextElo - 950)) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Active Equipped Squad Mini-Showcase */}
            <div className="lobby-active-squad-box">
              <div className="las-top">
                <span>
                  当前出战编队：<strong>{playerRoster.badgeIcon} {playerRoster.name}</strong>（已配 {totalSquadEp}/4 EP）
                </span>
                <button
                  id="lobby-edit-squad-btn"
                  type="button"
                  className="cream-rivet-btn"
                  onClick={() => {
                    sfx.playClick();
                    setMode('pve');
                    setSetupStep('squad');
                  }}
                >
                  🛠️ 更换队伍 / 配装 ▸
                </button>
              </div>
              <div className="las-avatars-row">
                {playerRoster.operatives.map((op) => (
                  <button
                    key={op.templateId}
                    type="button"
                    className="las-mini-tile"
                    onClick={() => {
                      sfx.playClick();
                      setInspectTemplate(op);
                    }}
                    title={`点击查看 ${op.name} 数据卡`}
                  >
                    <img
                      src={getOperativeDataUrl(op, true)}
                      alt={op.shortName}
                      className="kt-chibi-img"
                    />
                    <span>{op.shortName}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 2. Four Competitive Mode Entry Cards (inspired by WeChat Chess / Go Mini-Programs) */}
          <section className="lobby-modes-grid">
            {/* Card 1: Ranked Matchmaking vs Tactical AI */}
            <div className="lobby-mode-card gold-card">
              <div className="lmc-head">
                <span className="lmc-icon">⚔️</span>
                <div>
                  <div className="lmc-tag">棋力排位评测 · 9级 ~ 九段</div>
                  <h3>段位排位对弈</h3>
                </div>
              </div>
              <p className="lmc-desc">
                对标象棋/围棋段位升降赛！携带当前主力小队，进入赛前双 D6 抽取地图与主任务，支持局内<strong>胜率天平、步时1分/1分30秒 + 3分钟备用时（耗尽转10秒快棋）与悔棋（限2次）</strong>，获胜赢取棋力分晋升段位！
              </p>
              <div className="lmc-actions">
                <button
                  id="lobby-quick-ranked-btn"
                  type="button"
                  className="kt-yellow-cta"
                  onClick={() => {
                    sfx.playClick();
                    setMode('pve');
                    setIsRankedMatch(true);
                    setAiDifficulty(profile.elo >= 1180 ? 'veteran' : 'recruit');
                    setSetupStep('mission');
                  }}
                >
                  ⚡ 立即匹配排位（去 Roll 地图开战）▸
                </button>
              </div>
            </div>

            {/* Card 2: Friend Match (Same-screen Hotseat & 4-digit Room Invite) */}
            <div className="lobby-mode-card blue-card">
              <div className="lmc-head">
                <span className="lmc-icon">🤝</span>
                <div>
                  <div className="lmc-tag">好友切磋 · 盲选交接同屏 / 4位房号约战</div>
                  <h3>好友对弈擂台</h3>
                </div>
              </div>
              <p className="lmc-desc">
                同屏双人采用<strong>防偷窥三步盲选流程</strong>：1P 配置完队伍/军备/机密暗牌与押注后递交手机给 2P 独立配置，第 3 步<strong>同时揭晓双方阵容并共同 Roll 地图任务</strong>（机密卡与押注全程保密）！
              </p>
              <div className="lmc-btn-duo">
                <button
                  id="lobby-hotseat-pvp-btn"
                  type="button"
                  className="cream-rivet-btn"
                  onClick={() => {
                    sfx.playClick();
                    setMode('pvp');
                    setIsRankedMatch(false);
                    setMobileStep1Tab('team');
                    setSetupStep('squad');
                  }}
                >
                  ⚔️ 同屏双人盲选对弈 ▸
                </button>
                <button
                  id="lobby-room-pvp-btn"
                  type="button"
                  className="ploy-cast-btn"
                  onClick={() => {
                    sfx.playClick();
                    setMode('online_pvp');
                    setIsRankedMatch(false);
                    setSetupStep('mission');
                  }}
                >
                  🏠 4位房号联机约战 ▸
                </button>
              </div>
            </div>
          </section>

          {/* 3. Chess-Style Tactical Endgame Puzzles Strip (残局闯关) */}
          <section className="lobby-puzzles-panel">
            <div className="lpp-header">
              <div>
                <h3>🧩 战锤实战残局闯关（象棋式一回合解杀挑战）</h3>
                <p>
                  不用打满 4 个大回合！每关精选一个绝境实战棋盘，1 分钟体验【元素风暴隐蔽冲锋】【兽人破墙捆绑炸药】【浓烟破警戒绝杀】核心博弈乐趣！
                </p>
              </div>
              <span className="lpp-progress-pill">
                已破局 {profile.clearedPuzzles.length} / {ENDGAME_PUZZLES.length}
              </span>
            </div>

            <div className="puzzles-grid">
              {ENDGAME_PUZZLES.map((pz) => {
                const cleared = profile.clearedPuzzles.includes(pz.meta.id);
                return (
                  <div
                    key={pz.meta.id}
                    className={`puzzle-card ${cleared ? 'cleared' : ''}`}
                  >
                    <div className="pz-top">
                      <span className="pz-diff-tag">{pz.meta.difficultyLabel}</span>
                      {cleared && <span className="pz-cleared-tag">✅ 已通关</span>}
                    </div>
                    <div className="pz-title">
                      {pz.badgeIcon} {pz.meta.title}
                    </div>
                    <div className="pz-matchup">
                      🔵 {pz.playerFactionLabel} vs 🔴 {pz.enemyFactionLabel}
                    </div>
                    <p className="pz-goal">{pz.meta.goalDesc}</p>
                    <button
                      id={`start-${pz.meta.id}-btn`}
                      type="button"
                      className="ploy-cast-btn pz-play-btn"
                      onClick={() => {
                        sfx.playStormOrBuff();
                        const pState = pz.buildState();
                        onStartBattleState({
                          ...pState,
                          clockConfig: CLOCK_PRESETS.unlimited,
                          turnClockSeconds: 0,
                        });
                      }}
                    >
                      ♟️ 摆盘闯关 ▸
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 4. Out-of-Game Study Center Strip: Maps, Pre-Game D6 Ritual & Faction Tactics */}
          <section className="lobby-library-strip">
            <div className="lls-copy">
              <div className="lls-kicker">📚 局外研习室 · KT 战区地图与战术档案馆</div>
              <h3>提前熟悉 3 张杀戮区立体地图、开局双 D6 投掷流程、12 张任务卡与全部 {ALL_ROSTERS.length} 队团策连招</h3>
              <p>
                不用等进对局才临时翻卡！点击右侧入口即可随时预览俯视地形、学习 1F/2F 攀爬与舱门博弈、对比各阵营教条与通用战术指令。
              </p>
            </div>
            <div className="lls-actions">
              <button
                id="lobby-open-maps-btn"
                type="button"
                className="cream-rivet-btn"
                onClick={() => openLibrary('maps')}
              >
                🗺️ 浏览 3 张战区地图
              </button>
              <button
                id="lobby-open-missions-btn"
                type="button"
                className="cream-rivet-btn"
                onClick={() => openLibrary('missions')}
              >
                🎯 开局投掷 &amp; 任务卡
              </button>
              <button
                id="lobby-open-factions-btn"
                type="button"
                className="ploy-cast-btn"
                onClick={() => openLibrary('factions')}
              >
                🏴 {ALL_ROSTERS.length} 队战术与团策库 ▸
              </button>
            </div>
          </section>
        </main>
      )}

      {/* ==================== VIEW 1 (AND PVP STEP 2): LEFT = SELECT TEAM, RIGHT = OPERATIVES + 4EP GEAR (+ SECRET CARDS IN PVP) ==================== */}
      {(setupStep === 'squad' || setupStep === 'pvp_p2') && (
        <>
          {mode === 'pvp' && (
            <div
              id={
                isEditingEnemy
                  ? 'pvp-red-privacy-banner'
                  : 'pvp-blue-privacy-banner'
              }
              className={`pvp-privacy-banner ${isEditingEnemy ? 'red' : 'blue'}`}
            >
              <div className="pvp-pb-main">
                <span className="pvp-pb-badge">
                  {isEditingEnemy
                    ? '🔴 第 2 / 3 步 · 2P 红方指挥官私密配置'
                    : '🔵 第 1 / 3 步 · 1P 蓝方指挥官私密配置'}
                </span>
                <strong>
                  {isEditingEnemy
                    ? '1P 蓝方配置已加密封存 🔒 请 2P 红方独立完成【选队 · 4EP配装 · 机密战术暗牌 · 秘密押注】，完成后双方阵容将在第 3 步同时揭晓！'
                    : '请勿让 2P 红方看屏 👀 请 1P 蓝方独立完成【选队 · 4EP配装 · 机密战术暗牌 · 秘密押注】，点击底部按钮封存后再将手机递交给对方！'}
                </strong>
              </div>
            </div>
          )}

          <main className="setup-columns step1-lr-grid">
            {/* LEFT COLUMN: Choose Specific Kill Team */}
            <section
              className={`setup-col ${
                mobileStep1Tab === 'team' ? 'mob-show' : 'mob-hide'
              }`}
            >
              <div className="col-section-banner">
                <span>
                  ① 选择{isEditingEnemy ? ' 2P 红方' : mode === 'pvp' ? ' 1P 蓝方' : ''}具体杀戮小队 · SELECT KILL TEAM
                </span>
              </div>

              <div className="faction-card-stack">
                {FACTION_GROUPS.map((group) => {
                  const isSelected = curFactionId === group.id;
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
                      className={`kt-faction-card ${isSelected ? 'selected' : ''}`}
                      onClick={() => handleSelectFactionGroup(group)}
                    >
                      <div
                        className={`faction-card-check-box ${
                          isSelected ? 'checked' : ''
                        }`}
                      >
                        {isSelected ? '✓' : ''}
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
                            <span className="faction-en-sub">{group.nameEn}</span>
                          </div>
                          <p className="faction-card-tagline">{group.tagline}</p>

                          {group.rosters.length > 1 && isSelected && (
                            <div
                              className="roster-variant-switcher"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {group.rosters.map((r) => (
                                <button
                                  key={r.id}
                                  id={`roster-variant-${r.id}`}
                                  type="button"
                                  className={`variant-pill-btn ${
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
                                      setSelectedRosterId(r.id);
                                      if (vt) setSelectedTacOpId(vt.id);
                                    }
                                  }}
                                >
                                  {r.badgeIcon}{' '}
                                  {r.id === 'sw_wolf_scouts'
                                    ? '狼群侦察兵 (元素风暴)'
                                    : '动力甲猎杀群 (雷锤狼爪)'}
                                </button>
                              ))}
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
                <div className="kt-coach-note">📖 {curCustomRoster.tabletopIntro}</div>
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
                              className={`sub-opt-btn ${active ? 'active' : ''}`}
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
                              <div className="sub-opt-desc">{opt.description}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
              </div>
            </section>

            {/* RIGHT COLUMN: TOP = PER-OPERATIVE CONFIG, MIDDLE = 4 EP GEAR, BOTTOM (IN PVP) = SECRET TAC OP & PRIMARY BET */}
            <section
              className={`setup-col ${
                mobileStep1Tab === 'loadout' ? 'mob-show' : 'mob-hide'
              }`}
            >
              <div className="col-section-banner">
                <span>
                  ② {isEditingEnemy ? '2P 红方' : mode === 'pvp' ? '1P 蓝方' : ''}单队配置：队员武备在上方 · 阵营与通用装备库在下方（
                  {curTotalEp}/{MAX_PERSONAL_EP} EP）
                </span>
              </div>

              {/* TOP SECTION: PER-OPERATIVE WEAPONS, PERSONAL WARGEAR & STANCE */}
              <div
                id="squad-loadout-customizer"
                className="setup-config-card squad-customizer-card"
                style={{ marginTop: 0 }}
              >
                <div className="customizer-top-bar">
                  <div>
                    <div className="customizer-title">
                      👥 队员配置（{curCustomRoster.operatives.length} 名出战特工 · 点击头像查看完整属性卡）
                    </div>
                    <div className="customizer-sub">
                      逐一调整队员主副武器、挂载本队专属圣物装备（如太空野狼的狼牙项链/纯洁符印、兽人的捆绑炸药包等）与开局姿态
                    </div>
                  </div>

                  <div className="customizer-actions">
                    <div className="ep-pips-pill">
                      <span className="ep-dots-row">
                        {Array.from({ length: MAX_PERSONAL_EP }).map((_, i) => (
                          <i
                            key={i}
                            className={`ep-pip-dot ${
                              i < curTotalEp ? 'used' : ''
                            }`}
                          />
                        ))}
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
                    const initOrder: OrderState = opCfg.initialOrder ?? 'conceal';
                    const weaponOptions = getOperativeWeaponOptions(origOp);
                    const availableGear = getAvailablePersonalWargearForOperative(
                      curBaseRoster.factionId,
                      origOp,
                      custOp.weapons
                    );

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
                              setInspectTemplate(custOp);
                            }}
                            title="点击查看完整数据卡"
                          >
                            <img
                              src={getOperativeDataUrl(custOp, !isEditingEnemy)}
                              alt={custOp.shortName}
                              className="kt-chibi-img op-custom-avatar"
                            />
                            <div>
                              <div className="op-custom-name">
                                {custOp.name} <span className="info-hint">ⓘ</span>
                              </div>
                              <div className="op-custom-stats">
                                <span
                                  className={
                                    custOp.wounds > origOp.wounds
                                      ? 'stat-boosted'
                                      : ''
                                  }
                                >
                                  HP {custOp.wounds}
                                </span>{' '}
                                ·{' '}
                                <span
                                  className={
                                    custOp.move > origOp.move
                                      ? 'stat-boosted'
                                      : ''
                                  }
                                >
                                  移 {custOp.move}"
                                </span>{' '}
                                · APL {custOp.apl} · 甲{' '}
                                {custOp.invulnSave
                                  ? `${custOp.invulnSave}+无敌`
                                  : `${custOp.save}+`}
                              </div>
                            </div>
                          </button>

                          <div
                            className="order-mini-toggle-group"
                            title="预设该特工开局入场时的战术姿态（部署阶段与激活前仍可修改）"
                          >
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
                                handleSetInitialOrder(origOp.templateId, 'engage')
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
                                    selectedWepOpt === wOpt.id ? 'active' : ''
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
                                const isEquipped = equippedIds.includes(gItem.id);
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
                            {equippedIds.length > 0 && (
                              <div className="op-equipped-effects">
                                {equippedIds.map((gid) => {
                                  const gm = getPersonalWargearById(gid);
                                  return gm ? (
                                    <span key={gid} className="equipped-eff-note">
                                      {gm.icon} {gm.name}：{gm.shortEffect}
                                    </span>
                                  ) : null;
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* MIDDLE SECTION: UNIFIED 4 EP EQUIPMENT SHELF (FACTION EXCLUSIVE + UNIVERSAL) */}
              <div className="setup-config-card ep-master-card">
                <div className="eq-sub-block">
                  <div className="eq-sub-header">
                    <span>
                      ⚔️ 【{curBaseRoster.name.split(' · ')[0]}】阵营专属装备总览（点击可快捷配发给队员）
                    </span>
                    <span className="eq-sub-count">已占 {curSpentFactionEp} EP</span>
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
                          onClick={() => handleShelfToggleFactionGear(fItem.id)}
                          title={fItem.detailDesc}
                        >
                          <div className="feq-card-top">
                            <span className="tac-arch-tag feq-ep">
                              {fItem.teamWideNonGrot ? '全队光环' : '阵营专属'} · {fItem.epCost} EP
                            </span>
                            {isMounted && (
                              <span className="feq-carrier-tag">
                                ✅{' '}
                                {fItem.teamWideNonGrot
                                  ? '全队老大(非屁精)'
                                  : carriers.map((c) => c.shortName).join(', ')}
                              </span>
                            )}
                          </div>
                          <div className="crit-choice-name">
                            {fItem.icon} {fItem.name}
                          </div>
                          <div className="crit-choice-desc">{fItem.shortEffect}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="eq-sub-block" style={{ marginTop: 10 }}>
                  <div className="eq-sub-header">
                    <span>🛠️ 战区通用装备 · UNIVERSAL EQUIPMENT（全队共享 · 每件 1 EP）</span>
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
                            <span className="ueq-kind-note">{meta.tagLabel}</span>
                          </div>
                          <div className="crit-choice-name">
                            {chosen ? '✅ ' : ''}
                            {eq.icon} {eq.name}
                          </div>
                          <div className="crit-choice-desc">{eq.summary}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* PVP ONLY: PRIVATE SECRET TAC OP & SECRET PRIMARY OP BET (LOCKED BEFORE HANDOVER!) */}
              {mode === 'pvp' && (
                <div
                  id="pvp-secret-cards-config"
                  className="setup-config-card pvp-secret-pick-card"
                >
                  <div className="col-section-banner" style={{ marginBottom: 8 }}>
                    <span>
                      ③ 私密暗牌：{isEditingEnemy ? '🔴 2P 红方' : '🔵 1P 蓝方'}【机密战术卡 · TAC OP】与【秘密主攻押注】
                    </span>
                  </div>
                  <p className="pvp-secret-hint">
                    🔒 以下两项暗牌属于<strong>绝对机密情报</strong>：下一步双方同时亮出队伍编制时<strong>不会公布暗牌内容</strong>，对局中在主动翻开前与第 4 回合终局结算前均对对手严格保密！
                  </p>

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
                          <span className="tac-arch-tag">{to.archetypeName}</span>
                          {curActiveTacOp.id === to.id && (
                            <span className="tac-rec-badge">🔒 已选暗牌</span>
                          )}
                        </div>
                        <div className="crit-choice-name">🃏 {to.name}</div>
                        <div className="crit-choice-desc">{to.scoringDesc}</div>
                      </button>
                    ))}
                  </div>

                  <div className="primary-op-bet-row">
                    <span>
                      ⭐ 秘密主攻押注（终局结算时该路线得分额外 +50%，最高 +3VP）：
                    </span>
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
          </main>

          {/* STEP 1 / PVP STEP 2 FOOTER */}
          <footer className="setup-bottom-bar">
            <div className="squad-preview-header">
              <span>
                {isEditingEnemy ? '🔴 2P 红方' : mode === 'pvp' ? '🔵 1P 蓝方' : ''}小队预览（
                {curCustomRoster.name} · {curCustomRoster.operatives.length} 人 · 军备{' '}
                {curTotalEp}/{MAX_PERSONAL_EP} EP
                {mode === 'pvp'
                  ? ` · 暗牌【${curActiveTacOp.name}】`
                  : ''}
                ）—— <em>点击任意 Q 版队员查看完整技能卡</em>
              </span>
            </div>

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
                      setInspectTemplate(op);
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
                      src={getOperativeDataUrl(op, !isEditingEnemy)}
                      alt={op.shortName}
                      className="kt-chibi-img squad-portrait-img"
                    />
                    <span className="squad-portrait-name">{op.shortName}</span>
                    {wgTags[0] && (
                      <span className="squad-wg-mini-tag">{wgTags[0]}</span>
                    )}
                  </button>
                );
              })}
            </div>

            {mode === 'pvp' && setupStep === 'squad' ? (
              <button
                id="go-pvp-handover-btn"
                type="button"
                className="kt-yellow-cta launch-btn"
                onClick={() => {
                  sfx.playStormOrBuff();
                  setMobileStep1Tab('team');
                  setSetupStep('pvp_handover');
                }}
              >
                <span>
                  🔒 锁定 1P 蓝方全部配置 · 递交手机给 2P 红方 ▸
                </span>
              </button>
            ) : mode === 'pvp' && setupStep === 'pvp_p2' ? (
              <button
                id="lock-pvp-p2-go-step3-btn"
                type="button"
                className="kt-yellow-cta launch-btn"
                onClick={() => {
                  sfx.playStormOrBuff();
                  setSetupStep('mission');
                }}
              >
                <span>
                  🔒 锁定 2P 红方全部配置 · 下一步：同时公布双方阵容 & Roll 地图任务 ▸
                </span>
              </button>
            ) : (
              <button
                id="go-step2-mission-btn"
                type="button"
                className="kt-yellow-cta launch-btn"
                onClick={() => {
                  sfx.playClick();
                  setSetupStep('mission');
                }}
              >
                <span>
                  🛡️ 确认小队与配装 · 下一步：Roll 地图与任务卡 ▸
                </span>
              </button>
            )}
          </footer>
        </>
      )}

      {/* ==================== INTERSTITIAL PRIVACY CURTAIN: HAND DEVICE FROM 1P BLUE TO 2P RED ==================== */}
      {setupStep === 'pvp_handover' && (
        <main className="pvp-handover-stage">
          <div className="pvp-handover-curtain">
            <div className="phc-seal-icon">📱🔒</div>
            <span className="phc-step-pill">
              同屏双人防窥交接 · PASS &amp; PLAY PRIVACY SHIELD
            </span>
            <h2>🔵 1P 蓝方全部配置与暗牌已加密封存！</h2>
            <p className="phc-lead">
              请现在将手机 / 平板递交给 <strong>🔴 2P 红方指挥官</strong>。
              <br />
              当前页面已完全隐藏 1P 蓝方所选的队伍、配装、机密战术卡与主攻押注。
            </p>

            <div className="phc-sealed-grid">
              <div className="phc-sealed-item">
                <span>🛡️ 1P 出战小队与队员武备</span>
                <strong>🔒 已封存（第 3 步同时亮阵）</strong>
              </div>
              <div className="phc-sealed-item">
                <span>🎒 1P 阵营圣物与通用装备</span>
                <strong>🔒 已封存（第 3 步同时亮阵）</strong>
              </div>
              <div className="phc-sealed-item secret">
                <span>🃏 1P 机密战术卡 (Tac Op)</span>
                <strong>🔒 绝密暗牌（对局翻开前不公开）</strong>
              </div>
              <div className="phc-sealed-item secret">
                <span>⭐ 1P 秘密主攻押注 (Primary Bet)</span>
                <strong>🔒 绝密押注（第 4 回合终局揭晓）</strong>
              </div>
            </div>

            <div className="phc-actions">
              <button
                id="unlock-pvp-p2-btn"
                type="button"
                className="kt-yellow-cta launch-btn"
                onClick={() => {
                  sfx.playClick();
                  setMobileStep1Tab('team');
                  setSetupStep('pvp_p2');
                }}
              >
                <span>🔴 我是 2P 红方指挥官 · 解锁开始红方独立配置 ▸</span>
              </button>

              <button
                id="abort-pvp-blind-btn"
                type="button"
                className="cream-rivet-btn"
                onClick={() => {
                  sfx.playClick();
                  setSetupStep('lobby');
                }}
              >
                ↺ 放弃本轮双人盲选 · 返回对弈大厅
              </button>
            </div>
          </div>
        </main>
      )}

      {/* ==================== VIEW 2 / PVP STEP 3: SIMULTANEOUS ROSTER REVEAL (PVP) + ROLL MAP & CRIT OP ==================== */}
      {setupStep === 'mission' && (
        <>
          {mode === 'pvp' ? (
            <section
              id="pvp-simultaneous-reveal-panel"
              className="pvp-simultaneous-reveal-panel"
            >
              <div className="pvp-sr-header">
                <div>
                  <span className="pvp-sr-kicker">
                    ⚔️ 第 3 / 3 步 · 双方明牌编制同时揭晓（SIMULTANEOUS ROSTER REVEAL）
                  </span>
                  <h3>
                    蓝红双方出战小队、队员武备与 4EP 军备现已同时公布！双方【机密战术卡】与【秘密主攻押注】继续严格保密 🔒
                  </h3>
                </div>
                <button
                  id="restart-pvp-blind-top-btn"
                  type="button"
                  className="cream-rivet-btn"
                  onClick={() => {
                    sfx.playClick();
                    setMobileStep1Tab('team');
                    setSetupStep('squad');
                  }}
                >
                  ↺ 重新盲选双方队伍与暗牌
                </button>
              </div>

              <div className="pvp-simultaneous-reveal-grid">
                {/* 1P BLUE REVEALED ROSTER */}
                <div className="pvp-reveal-side-card blue">
                  <div className="prs-head">
                    <img
                      src={getFactionHeroDataUrl(
                        basePlayerRoster.factionId,
                        playerRoster.operatives[0]
                      )}
                      alt={playerRoster.name}
                      className="kt-chibi-img locked-squad-avatar"
                    />
                    <div className="prs-title-wrap">
                      <div className="prs-side-tag">🔵 1P 蓝方出战小队</div>
                      <div className="prs-team-name">
                        {playerRoster.badgeIcon} {playerRoster.name}
                      </div>
                      <div className="locked-squad-eq">
                        明牌军备 ({totalSquadEp}/{MAX_PERSONAL_EP} EP)：
                        {playerEquipment.map((eqId) => {
                          const m = getEquipmentRichMeta(eqId);
                          return (
                            <span key={eqId} className="locked-eq-pill">
                              {m.card.icon}
                              {m.card.name}
                            </span>
                          );
                        })}
                        {Object.entries(carrierMapByGearId).map(([gid, ops]) => {
                          const gm = getPersonalWargearById(gid);
                          return gm ? (
                            <span key={gid} className="locked-eq-pill faction">
                              {gm.icon}
                              {gm.name}({ops.map((o) => o.shortName).join('/')})
                            </span>
                          ) : null;
                        })}
                        {totalSquadEp === 0 && <span>未携带额外装备</span>}
                      </div>
                    </div>
                  </div>

                  <div className="prs-ops-row">
                    {playerRoster.operatives.map((op) => {
                      const initOrder =
                        activeSquadCustom[op.templateId]?.initialOrder ??
                        'conceal';
                      return (
                        <button
                          key={op.templateId}
                          type="button"
                          className="prs-op-chip"
                          onClick={() => {
                            sfx.playClick();
                            setInspectTemplate(op);
                          }}
                          title="点击查看 1P 蓝方该特工数据卡"
                        >
                          <img
                            src={getOperativeDataUrl(op, true)}
                            alt={op.shortName}
                            className="kt-chibi-img prs-op-img"
                          />
                          <span>{op.shortName}</span>
                          <em
                            className={
                              initOrder === 'engage' ? 'eng' : 'con'
                            }
                          >
                            {initOrder === 'engage' ? '▲攻' : '▼隐'}
                          </em>
                        </button>
                      );
                    })}
                  </div>

                  <div className="prs-secret-masks">
                    <span className="prs-mask-pill">
                      🃏 机密战术卡：🔒 已封存暗牌
                    </span>
                    <span className="prs-mask-pill">
                      ⭐ 秘密主攻押注：🔒 终局揭晓
                    </span>
                  </div>
                </div>

                {/* 2P RED REVEALED ROSTER */}
                <div className="pvp-reveal-side-card red">
                  <div className="prs-head">
                    <img
                      src={getFactionHeroDataUrl(
                        enemyRoster.factionId,
                        customizedEnemyRoster.operatives[0]
                      )}
                      alt={customizedEnemyRoster.name}
                      className="kt-chibi-img locked-squad-avatar"
                    />
                    <div className="prs-title-wrap">
                      <div className="prs-side-tag red">🔴 2P 红方出战小队</div>
                      <div className="prs-team-name">
                        {customizedEnemyRoster.badgeIcon}{' '}
                        {customizedEnemyRoster.name}
                      </div>
                      <div className="locked-squad-eq">
                        明牌军备 ({enemyTotalSquadEp}/{MAX_PERSONAL_EP} EP)：
                        {enemyEquipment.map((eqId) => {
                          const m = getEquipmentRichMeta(eqId);
                          return (
                            <span key={eqId} className="locked-eq-pill">
                              {m.card.icon}
                              {m.card.name}
                            </span>
                          );
                        })}
                        {Object.entries(enemyCarrierMapByGearId).map(
                          ([gid, ops]) => {
                            const gm = getPersonalWargearById(gid);
                            return gm ? (
                              <span key={gid} className="locked-eq-pill faction">
                                {gm.icon}
                                {gm.name}(
                                {ops.map((o) => o.shortName).join('/')})
                              </span>
                            ) : null;
                          }
                        )}
                        {enemyTotalSquadEp === 0 && <span>未携带额外装备</span>}
                      </div>
                    </div>
                  </div>

                  <div className="prs-ops-row">
                    {customizedEnemyRoster.operatives.map((op) => {
                      const initOrder =
                        activeEnemySquadCustom[op.templateId]?.initialOrder ??
                        'conceal';
                      return (
                        <button
                          key={op.templateId}
                          type="button"
                          className="prs-op-chip"
                          onClick={() => {
                            sfx.playClick();
                            setInspectTemplate(op);
                          }}
                          title="点击查看 2P 红方该特工数据卡"
                        >
                          <img
                            src={getOperativeDataUrl(op, false)}
                            alt={op.shortName}
                            className="kt-chibi-img prs-op-img"
                          />
                          <span>{op.shortName}</span>
                          <em
                            className={
                              initOrder === 'engage' ? 'eng' : 'con'
                            }
                          >
                            {initOrder === 'engage' ? '▲攻' : '▼隐'}
                          </em>
                        </button>
                      );
                    })}
                  </div>

                  <div className="prs-secret-masks">
                    <span className="prs-mask-pill">
                      🃏 机密战术卡：🔒 已封存暗牌
                    </span>
                    <span className="prs-mask-pill">
                      ⭐ 秘密主攻押注：🔒 终局揭晓
                    </span>
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <div className="step2-locked-squad-bar">
              <div className="locked-squad-left">
                <img
                  src={getFactionHeroDataUrl(
                    basePlayerRoster.factionId,
                    playerRoster.operatives[0]
                  )}
                  alt={playerRoster.name}
                  className="kt-chibi-img locked-squad-avatar"
                />
                <div>
                  <div className="locked-squad-title">
                    出战小队：{playerRoster.badgeIcon} {playerRoster.name}（
                    {mode === 'pve'
                      ? isRankedMatch
                        ? `段位排位 · ${rankInfo.danLabel}`
                        : 'PVE 自由演练'
                      : '4位房号联机约战'}
                    ）
                  </div>
                  <div className="locked-squad-eq">
                    已配军备 ({totalSquadEp}/{MAX_PERSONAL_EP} EP)：
                    {playerEquipment.map((eqId) => {
                      const m = getEquipmentRichMeta(eqId);
                      return (
                        <span key={eqId} className="locked-eq-pill">
                          {m.card.icon}
                          {m.card.name}
                        </span>
                      );
                    })}
                    {Object.entries(carrierMapByGearId).map(([gid, ops]) => {
                      const gm = getPersonalWargearById(gid);
                      return gm ? (
                        <span key={gid} className="locked-eq-pill faction">
                          {gm.icon}
                          {gm.name}({ops.map((o) => o.shortName).join('/')})
                        </span>
                      ) : null;
                    })}
                    {totalSquadEp === 0 && <span>未携带额外装备</span>}
                  </div>
                </div>
              </div>

              <div className="step2-bar-right-btns">
                {/* 3-Stage Chess/Go Match Clock Presets (Step Time + Reserve Bank -> 10s Blitz!) */}
                <div className="clock-toggle-pills">
                  <button
                    type="button"
                    className={`mini-pill ${
                      clockPreset === 'standard_60_180' ? 'active' : ''
                    }`}
                    onClick={() => setClockPreset('standard_60_180')}
                    title="默认每步 1分00秒 + 全场 3分00秒 备用时；备用时耗尽后强制进入每步 10秒 快棋读秒！"
                  >
                    ⏱️ 标准棋钟 (1分+备3分→10s快棋)
                  </button>
                  <button
                    type="button"
                    className={`mini-pill ${
                      clockPreset === 'long_90_300' ? 'active' : ''
                    }`}
                    onClick={() => setClockPreset('long_90_300')}
                    title="每步 1分30秒 + 全场 5分00秒 备用时；备用时耗尽后强制进入每步 10秒 快棋读秒！"
                  >
                    🕰️ 长考慢棋 (1分30+备5分→10s快棋)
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

                <button
                  id="back-to-step1-btn"
                  type="button"
                  className="cream-rivet-btn"
                  onClick={() => {
                    sfx.playClick();
                    setSetupStep('squad');
                  }}
                >
                  ‹ 修改队伍与装备
                </button>
              </div>
            </div>
          )}

          {mode === 'online_pvp' && (
            <div className="online-room-bar" style={{ margin: '8px 12px 0' }}>
              <div className="online-room-actions">
                <button
                  id="create-room-btn"
                  type="button"
                  className="ploy-cast-btn"
                  onClick={handleCreateRoom}
                >
                  🏠 作为蓝方房主创建约战房
                </button>
                {roomHostCode && (
                  <span className="room-code-badge">房间号：{roomHostCode}</span>
                )}
                <span className="or-divider">或</span>
                <input
                  id="join-room-input"
                  type="text"
                  maxLength={4}
                  placeholder="输入4位房间号"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value)}
                  className="room-code-input"
                />
                <button
                  id="join-room-btn"
                  type="button"
                  className="cream-rivet-btn"
                  onClick={handleJoinRoom}
                >
                  🔗 作为红方入座对战
                </button>
              </div>
              {roomStatusMsg && (
                <div className="online-room-status">{roomStatusMsg}</div>
              )}
            </div>
          )}

          <main className="setup-columns step2-lr-grid">
            {/* LEFT: Dual D6 Roll Map & Crit Op (+ AI Opponent in PVE only) */}
            <section className="setup-col mob-show">
              <div className="col-section-banner">
                <span>① 赛前战区公开抽签：Roll 杀戮区地图 &amp; Roll 公共主要任务卡</span>
              </div>

              <div className="setup-config-card mission-roll-arena">
                <div className="config-label-row">
                  <span>
                    🎲 投掷双 D6 抽取【杀戮区地形】与【主要任务卡 · CRIT OP】
                  </span>
                  <button
                    id="toggle-manual-mission-btn"
                    type="button"
                    className={`mini-pill ${manualMissionPick ? 'active' : ''}`}
                    onClick={() => {
                      sfx.playClick();
                      setManualMissionPick((v) => !v);
                    }}
                  >
                    {manualMissionPick
                      ? '📋 收起手动挑卡'
                      : '📋 手动指定地图/任务'}
                  </button>
                </div>

                <button
                  id="roll-map-and-crit-btn"
                  type="button"
                  className={`ploy-cast-btn roll-both-cta ${
                    mapRollVal === undefined && critRollVal === undefined
                      ? 'pulse-cta'
                      : ''
                  }`}
                  onClick={triggerRollBothMapAndCrit}
                  disabled={rollingMap || rollingCrit}
                  style={{ marginBottom: 10 }}
                >
                  🎲{' '}
                  {mapRollVal !== undefined || critRollVal !== undefined
                    ? '重新投骰抽取【杀戮区地图 + 主要任务卡】'
                    : '点击投掷双 D6 抽取【杀戮区地图 + 主要任务卡】'}
                </button>

                <div className="mission-dice-pair">
                  <div className="mission-die-card">
                    <div className="mission-die-top">
                      <PixelD6Cube
                        value={mapRollVal}
                        variant={mapRollVal !== undefined ? 'blue' : 'unrolled'}
                        isTumbling={rollingMap}
                        label={
                          mapRollVal !== undefined
                            ? `地图骰: ${mapRollVal}点`
                            : '待投地图骰'
                        }
                      />
                      <div className="mission-die-meta">
                        <div className="die-table-title">🗺️ 杀戮区地形表 (D6)</div>
                        <div className="die-table-lines">
                          <span>1–2：沃库斯 · 3：绞架暗渊</span>
                          <span>4：芬里斯 · 5–6：哈米吉多顿（6图）</span>
                        </div>
                        <button
                          id="roll-killzone-btn"
                          type="button"
                          className="cream-rivet-btn subtle roll-single-btn"
                          onClick={triggerRollKillzone}
                          disabled={rollingMap}
                        >
                          🎲{' '}
                          {mapRollVal !== undefined ? '单重投地图' : '单投地图骰'}
                        </button>
                      </div>
                    </div>

                    <div className="rolled-result-box">
                      <div className="rolled-badge-row">
                        <span className="rolled-status-tag">
                          {mapRollVal !== undefined
                            ? `🎲 投出 ${mapRollVal} 点命中`
                            : manualMissionPick
                            ? '✋ 手动指定战区'
                            : `待投骰（未投开战自动抽签 · 预览 ${getKillzoneDiceBadge(
                                activeKillzone.id
                              )}）`}
                        </span>
                      </div>
                      <div className="rolled-card-title">{activeKillzone.name}</div>
                      <div className="rolled-card-desc">
                        {activeKillzone.subtitle}
                      </div>
                      {isArmageddonMapId(activeKillzone.id) && (
                        <div className="armageddon-submap-bar">
                          <span className="armageddon-submap-label">布局:</span>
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
                        <button
                          id="step2-inspect-map-btn"
                          type="button"
                          className="cream-rivet-btn subtle mini-inspect-btn"
                          onClick={() => openLibrary('maps')}
                        >
                          🔍 全图地形与三线战术解析
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="mission-die-card">
                    <div className="mission-die-top">
                      <PixelD6Cube
                        value={critRollVal}
                        variant={critRollVal !== undefined ? 'crit' : 'unrolled'}
                        isTumbling={rollingCrit}
                        label={
                          critRollVal !== undefined
                            ? `主任务: ${critRollVal}点`
                            : '待投任务骰'
                        }
                      />
                      <div className="mission-die-meta">
                        <div className="die-table-title">
                          🚩 主要任务表 (D6 · 6VP)
                        </div>
                        <div className="die-table-lines">
                          <span>1：轨道传输 · 2：稳固阵地 · 3：军火搜刮</span>
                          <span>4：情报截获 · 5：信号脉冲 · 6：序列破译</span>
                        </div>
                        <button
                          id="roll-critop-btn"
                          type="button"
                          className="cream-rivet-btn subtle roll-single-btn"
                          onClick={triggerRollCritOp}
                          disabled={rollingCrit}
                        >
                          🎲{' '}
                          {critRollVal !== undefined
                            ? '单重投主任务'
                            : '单投任务骰'}
                        </button>
                      </div>
                    </div>

                    <div className="rolled-result-box">
                      <div className="rolled-badge-row">
                        <span className="rolled-status-tag crit">
                          {critRollVal !== undefined
                            ? `🎲 投出 ${critRollVal} 点命中`
                            : manualMissionPick
                            ? '✋ 手动指定主任务'
                            : `待投骰（未投开战自动抽签 · 预览 ${getCritOpDiceBadge(
                                activeCritOp.id
                              )}）`}
                        </span>
                      </div>
                      <div className="rolled-card-title">{activeCritOp.name}</div>
                      <div className="rolled-card-desc">
                        {activeCritOp.shortRule}
                      </div>
                    </div>
                  </div>
                </div>

                {manualMissionPick && (
                  <div className="manual-mission-drawer">
                    <div className="manual-sub-label">🗺️ 手动切换杀戮区地图：</div>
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
                          <div className="kz-choice-sub">{kz.subtitle}</div>
                        </button>
                      ))}
                    </div>

                    <div className="manual-sub-label" style={{ marginTop: 8 }}>
                      🚩 手动切换主要任务卡 (Crit Op)：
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
                          <div className="crit-choice-name">{co.name}</div>
                          <div className="crit-choice-desc">{co.shortRule}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {basePlayerRoster.subOptions &&
                basePlayerRoster.subOptions.length > 0 && (
                  <div className="setup-config-card setup-doctrine-card">
                    <div className="config-label-row">
                      <span>
                        ⚙️ 初始{basePlayerRoster.subOptionsTitle || '阵营教条'}（局内战略阶段也可随时切换）
                      </span>
                      <button
                        type="button"
                        className="cream-rivet-btn subtle"
                        onClick={() => openLibrary('factions')}
                      >
                        📖 查看该队全部团策
                      </button>
                    </div>
                    <div className="sub-options-grid">
                      {basePlayerRoster.subOptions.map((opt) => {
                        const chosenId =
                          playerSubOptionByRoster[basePlayerRoster.id] ??
                          basePlayerRoster.subOptions?.[0]?.id;
                        const active = chosenId === opt.id;
                        return (
                          <button
                            key={opt.id}
                            id={`select-doctrine-${opt.id}`}
                            type="button"
                            className={`sub-opt-btn ${active ? 'active' : ''}`}
                            onClick={() => {
                              sfx.playClick();
                              setPlayerSubOptionByRoster((prev) => ({
                                ...prev,
                                [basePlayerRoster.id]: opt.id,
                              }));
                            }}
                          >
                            <div className="sub-opt-name">
                              {active ? '✅ ' : ''}
                              {opt.name}
                            </div>
                            <div className="sub-opt-desc">{opt.description}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

              {mode === 'pve' && (
                <div className="setup-config-card">
                  <div className="config-label-row">
                    <span>🎯 匹配对手阵容与棋力档位</span>
                    <div className="diff-pills">
                      <button
                        type="button"
                        className={`mini-pill ${
                          aiDifficulty === 'recruit' ? 'active' : ''
                        }`}
                        onClick={() => setAiDifficulty('recruit')}
                      >
                        初级棋力 AI
                      </button>
                      <button
                        type="button"
                        className={`mini-pill ${
                          aiDifficulty === 'veteran' ? 'active' : ''
                        }`}
                        onClick={() => setAiDifficulty('veteran')}
                      >
                        高段老兵 AI
                      </button>
                    </div>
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
                        {r.badgeIcon} {r.name.replace('太空野狼 · ', '野狼·')}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* RIGHT: Match Clock + Secret Card Seal Summary in PVP, or Tac Op Picker in PVE/Online */}
            <section className="setup-col mob-show">
              {mode === 'pvp' ? (
                <>
                  <div className="col-section-banner">
                    <span>② 设定对弈棋钟 &amp; 核对同屏双人暗牌保密规则</span>
                  </div>

                  <div className="setup-config-card">
                    <div className="config-label-row">
                      <span>⏱️ 三段式对弈棋钟设定（步时 + 全场备用时 → 10s 快棋）</span>
                    </div>
                    <div className="crit-cards-grid">
                      <button
                        type="button"
                        className={`crit-choice-card ${
                          clockPreset === 'standard_60_180' ? 'active' : ''
                        }`}
                        onClick={() => setClockPreset('standard_60_180')}
                      >
                        <div className="tac-arch-tag">推荐竞技档</div>
                        <div className="crit-choice-name">
                          ⏱️ 标准棋钟（1分 + 备3分）
                        </div>
                        <div className="crit-choice-desc">
                          每步基础思考 60 秒 + 全场 3 分钟备用时间；备用时耗尽后进入每步 10 秒快棋读秒。
                        </div>
                      </button>

                      <button
                        type="button"
                        className={`crit-choice-card ${
                          clockPreset === 'long_90_300' ? 'active' : ''
                        }`}
                        onClick={() => setClockPreset('long_90_300')}
                      >
                        <div className="tac-arch-tag">深度推演档</div>
                        <div className="crit-choice-name">
                          🕰️ 长考慢棋（1分30 + 备5分）
                        </div>
                        <div className="crit-choice-desc">
                          每步基础思考 90 秒 + 全场 5 分钟备用时间；备用时耗尽后进入每步 10 秒快棋读秒。
                        </div>
                      </button>

                      <button
                        type="button"
                        className={`crit-choice-card ${
                          clockPreset === 'unlimited' ? 'active' : ''
                        }`}
                        onClick={() => setClockPreset('unlimited')}
                      >
                        <div className="tac-arch-tag">面基教学档</div>
                        <div className="crit-choice-name">♾️ 休闲无限时</div>
                        <div className="crit-choice-desc">
                          关闭倒计时读秒，适合好友同屏边聊战术边推演。
                        </div>
                      </button>
                    </div>
                  </div>

                  <div className="setup-rule-callout">
                    <div className="callout-head">
                      <strong>🔒 同屏双人防窥与交替部署机制说明</strong>
                    </div>
                    <p>
                      1. <strong>暗牌全程防窥</strong>：开战后顶部与侧栏均默认遮蔽未亮明的【机密战术卡】与【秘密主攻押注】；轮到本方行动时，可点开<strong>「🃏 任务情报」</strong>弹窗私密核对或正式宣告亮牌得分。
                      <br />
                      2. <strong>4&quot; 部署区交替布子</strong>：进入战场后由蓝红双方轮流在各自起始区摆棋并确认隐蔽/进攻姿态，全部就位后打响第 1 回合！
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="col-section-banner">
                    <span>② 主动选择我方【机密战术卡 · TAC OP】与主攻押注</span>
                  </div>

                  <div className="setup-config-card">
                    <div className="config-label-row">
                      <span>
                        🃏 我方专属【机密战术卡 · TAC OP】（满分 6VP · 玩家主动挑选）
                      </span>
                    </div>
                    <p className="mission-roll-intro" style={{ color: '#cfd8e6' }}>
                      结合左侧抽出的【{activeKillzone.name}】地形与敌方【{enemyRoster.name}】特点，主动选择一张机密得分路线：
                    </p>

                    <div className="crit-cards-grid">
                      {availableTacOps.map((to) => {
                        const isRec = to.id === recommendedTacOpId;
                        return (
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
                              <span className="tac-arch-tag">{to.archetypeName}</span>
                              {isRec && (
                                <span className="tac-rec-badge">⭐ 战区契合推荐</span>
                              )}
                            </div>
                            <div className="crit-choice-name">{to.name}</div>
                            <div className="crit-choice-desc">{to.scoringDesc}</div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="primary-op-bet-row">
                      <span>🔒 秘密主攻押注（终局该项额外加成 +50%，最高 +3VP）：</span>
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

                  <div className="setup-rule-callout">
                    <div className="callout-head">
                      <strong>♟️ 对弈规则说明（融合战锤 KT × 象棋/围棋对局体验）</strong>
                    </div>
                    <p>
                      局内配备<strong>实时局势胜率天平条</strong>、<strong>敌方上一手起止箭头标记</strong>、<strong>↩️ 悔棋撤回</strong>、<strong>💬 快捷战术喊话</strong>及<strong>🤝 议和 / 🏳️ 投子认负</strong>，让你像下一盘精妙快棋一样畅玩暗黑战棋对决！
                    </p>
                  </div>
                </>
              )}
            </section>
          </main>

          {mode !== 'online_pvp' && (
            <footer className="setup-bottom-bar step2-footer-row">
              <button
                id={
                  mode === 'pvp'
                    ? 'restart-pvp-blind-setup-btn'
                    : 'step2-back-squad-btn'
                }
                type="button"
                className="cream-rivet-btn step2-back-btn"
                onClick={() => {
                  sfx.playClick();
                  setMobileStep1Tab('team');
                  setSetupStep('squad');
                }}
              >
                {mode === 'pvp'
                  ? '↺ 重新盲选双方队伍与暗牌'
                  : '‹ 上一步：调整队伍与装备'}
              </button>

              <button
                id="confirm-squad-launch-btn"
                type="button"
                className="kt-yellow-cta launch-btn"
                onClick={() => handleLaunch(false)}
              >
                <span>
                  {mode === 'pvp'
                    ? '⚔️ 双方确认战区与主任务 · 进入杀戮区交替部署 ▸'
                    : '⚔️ 摆盘入座 · 进入杀戮区开局对弈 ▸'}
                </span>
              </button>
            </footer>
          )}
        </>
      )}

      {inspectTemplate && (() => {
        const isEnemyInspect =
          isEditingEnemy ||
          customizedEnemyRoster.operatives.includes(inspectTemplate);
        const modalRoster = isEnemyInspect ? customizedEnemyRoster : playerRoster;
        const modalEq = isEnemyInspect ? enemyEquipment : playerEquipment;
        return (
          <OperativeDetailModal
            template={inspectTemplate}
            factionLabel={modalRoster.name}
            bannerColor={modalRoster.themeColor}
            teamEquipment={modalEq}
            onClose={() => setInspectTemplate(null)}
          />
        );
      })()}

      {showCodex && <CodexModal onClose={() => setShowCodex(false)} />}

      {showLibrary && (
        <TacticalLibraryModal
          initialTab={libraryTab}
          initialKillzoneId={killzoneId}
          initialRosterId={basePlayerRoster.id}
          onSelectKillzoneForBattle={(pickedKzId) => {
            setMapRollVal(undefined);
            setKillzoneId(pickedKzId);
            setManualMissionPick(true);
            setSetupStep('mission');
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
