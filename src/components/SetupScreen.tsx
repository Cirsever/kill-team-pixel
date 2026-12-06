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
  applySquadCustomizationsToRoster,
  getAvailablePersonalWargearForOperative,
  getCritOpDiceBadge,
  getFactionEquipmentPool,
  getKillzoneDiceBadge,
  getOperativeWeaponOptions,
  getPersonalWargearById,
  getTotalSpentPersonalEp,
  getTotalSquadEpSpent,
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
import { PixelD6Cube } from './PixelDiceRoller';
import { OperativeDetailModal } from './OperativeDetailModal';
import { CodexModal } from './CardsAndCodexModal';

interface SetupScreenProps {
  onStartBattleState: (initialState: GameState) => void;
}

type SetupWizardStep = 'lobby' | 'squad' | 'mission';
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
  // Mini-Program Chess/Go Competitive Flow: Lobby Hub -> Squad & Gear (Left/Right) -> Mission Roll & Tac Op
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
  const [enemyRosterId, setEnemyRosterId] =
    useState<RosterDefinition['id']>('pm_bubonic');

  // Step 2: Pre-game Roll Map & Roll Crit Op state
  const [killzoneId, setKillzoneId] = useState<KillzoneMap['id']>('volkus');
  const [critOpId, setCritOpId] = useState<CritOpCard['id']>('transmission');
  const [mapRollVal, setMapRollVal] = useState<number | undefined>(undefined);
  const [critRollVal, setCritRollVal] = useState<number | undefined>(undefined);
  const [rollingMap, setRollingMap] = useState<boolean>(false);
  const [rollingCrit, setRollingCrit] = useState<boolean>(false);
  const [manualMissionPick, setManualMissionPick] = useState<boolean>(false);

  // Step 2: Tac Op & Secret Primary Bet
  const [selectedTacOpId, setSelectedTacOpId] =
    useState<TacOpCard['id']>('stalk_target');
  const [enemyTacOpId, setEnemyTacOpId] =
    useState<TacOpCard['id']>('central_control');
  const [primaryOp, setPrimaryOp] = useState<PrimaryOpChoice>('crit');
  const [enemyPrimaryOp, setEnemyPrimaryOp] = useState<PrimaryOpChoice>('crit');

  // Unified 4 EP Kill Team Equipment Pool (Universal Equipment 1EP each + Faction Equipment 1-2EP each)
  const [playerEquipment, setPlayerEquipment] = useState<EquipmentId[]>([
    'eq_smoke_grenade',
    'eq_purity_talisman',
  ]);
  const [squadCustomByRoster, setSquadCustomByRoster] = useState<
    Record<string, SquadCustomConfig>
  >({
    // Default Space Wolves start with Wolfteeth Necklace + Purity Seal on top of Smoke + Comms (4/4 EP)!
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

  // Online Room PVP state
  const [roomHostCode, setRoomHostCode] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [roomStatusMsg, setRoomStatusMsg] = useState<string | null>(null);

  const [mobileStep1Tab, setMobileStep1Tab] = useState<'team' | 'loadout'>('team');
  const [inspectTemplate, setInspectTemplate] = useState<OperativeTemplate | null>(
    null
  );
  const [showCodex, setShowCodex] = useState(false);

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

  const enemyRoster = useMemo(
    () => ALL_ROSTERS.find((r) => r.id === enemyRosterId) || ALL_ROSTERS[2],
    [enemyRosterId]
  );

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

  // ==================== D6 ROLL MAP & CRIT OP HANDLERS ====================
  const triggerRollKillzone = () => {
    if (rollingMap) return;
    sfx.playDiceClatter(1);
    setRollingMap(true);
    const val = rollD6();
    window.setTimeout(() => {
      setMapRollVal(val);
      setKillzoneId(resolveKillzoneFromD6(val));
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
      setKillzoneId(resolveKillzoneFromD6(mVal));
      setRollingMap(false);
    }, 360);
    window.setTimeout(() => {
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
    setSquadCustomByRoster((prevAll) => {
      const curRosterCfg = prevAll[basePlayerRoster.id] ?? {};
      const curOpCfg = curRosterCfg[templateId] ?? {};
      return {
        ...prevAll,
        [basePlayerRoster.id]: {
          ...curRosterCfg,
          [templateId]: updater(curOpCfg),
        },
      };
    });
  };

  const toggleUniversalEquipment = (id: EquipmentId) => {
    setPlayerEquipment((prev) => {
      if (prev.includes(id)) {
        sfx.playClick();
        return prev.filter((x) => x !== id);
      }
      if (spentFactionEp + prev.length + 1 > MAX_PERSONAL_EP) {
        return prev;
      }
      sfx.playClick();
      return [...prev, id];
    });
  };

  const handleShelfToggleFactionGear = (gearId: string) => {
    const item = getPersonalWargearById(gearId);
    if (!item) return;

    const currentCarriers = carrierMapByGearId[gearId] ?? [];
    if (currentCarriers.length > 0) {
      const targetOp = currentCarriers[currentCarriers.length - 1];
      sfx.playClick();
      updateOperativeCustom(targetOp.templateId, (prev) => ({
        ...prev,
        personalGearIds: (prev.personalGearIds ?? []).filter((id) => id !== gearId),
      }));
      return;
    }

    if (totalSquadEp + item.epCost > MAX_PERSONAL_EP) return;

    const targetOp = basePlayerRoster.operatives.find((origOp, idx) => {
      const custOp = playerRoster.operatives[idx] || origOp;
      const curGear = activeSquadCustom[origOp.templateId]?.personalGearIds ?? [];
      if (curGear.length >= 2 || curGear.includes(gearId)) return false;
      const pool = getAvailablePersonalWargearForOperative(
        basePlayerRoster.factionId,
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
    const origOp = basePlayerRoster.operatives.find(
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
    const curIds = activeSquadCustom[templateId]?.personalGearIds ?? [];
    const alreadyEquipped = curIds.includes(gearId);

    if (alreadyEquipped) {
      sfx.playClick();
      updateOperativeCustom(templateId, (prev) => ({
        ...prev,
        personalGearIds: (prev.personalGearIds ?? []).filter((id) => id !== gearId),
      }));
      return;
    }

    if (totalSquadEp + item.epCost > MAX_PERSONAL_EP || curIds.length >= 2) {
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
    setPlayerEquipment([]);
    setSquadCustomByRoster((prev) => ({
      ...prev,
      [basePlayerRoster.id]: {},
    }));
  };

  const handleRecommendFull4EpLoadout = () => {
    sfx.playStormOrBuff();
    const ops = basePlayerRoster.operatives;
    const nextCfg: SquadCustomConfig = {};

    if (basePlayerRoster.factionId === 'kommandos') {
      setPlayerEquipment(['eq_smoke_grenade']); // 1 EP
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
    } else if (basePlayerRoster.factionId === 'space_wolves') {
      setPlayerEquipment(['eq_smoke_grenade', 'eq_purity_talisman']); // 2 EP
      if (ops[0]) {
        nextCfg[ops[0].templateId] = {
          personalGearIds: ['sw_wolfteeth_necklace'], // 1 EP Space Wolves Wolfteeth!
          initialOrder: 'conceal',
        };
      }
      if (ops[1]) {
        nextCfg[ops[1].templateId] = {
          personalGearIds: ['sw_purity_seal'], // 1 EP Space Wolves Purity Seal!
          initialOrder: 'conceal',
        };
      }
    } else {
      setPlayerEquipment(['eq_smoke_grenade', 'eq_purity_talisman']); // 2 EP
      let rem = 2;
      for (const op of ops) {
        if (rem <= 0) break;
        const pool = getAvailablePersonalWargearForOperative(
          basePlayerRoster.factionId,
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

    setSquadCustomByRoster((prev) => ({
      ...prev,
      [basePlayerRoster.id]: nextCfg,
    }));
  };

  const handleSelectFactionGroup = (group: FactionGroup) => {
    sfx.playClick();
    setSelectedFactionId(group.id);
    const firstRoster = group.rosters[0];
    setSelectedRosterId(firstRoster.id);
    const validTac = TAC_OPS.find((t) =>
      firstRoster.archetypes.includes(t.archetype)
    );
    if (validTac) setSelectedTacOpId(validTac.id);
    if (enemyRoster.factionId === group.id) {
      const alt = ALL_ROSTERS.find((r) => r.factionId !== group.id);
      if (alt) setEnemyRosterId(alt.id);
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

    const finalKillzoneId =
      mapRollVal === undefined && !manualMissionPick
        ? resolveKillzoneFromD6(rollD6())
        : killzoneId;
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
        enemyEquipment: ['eq_frag_pack', 'eq_climbing_rope'],
        playerSquadCustom: activeSquadCustom,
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
                setSetupStep(setupStep === 'mission' ? 'squad' : 'lobby');
              }}
            >
              ‹ {setupStep === 'mission' ? '返回编队' : '对弈大厅'}
            </button>
          )}
          <span className="crest-wings">🪽💀🪽</span>
          <h1>
            {setupStep === 'lobby'
              ? '杀戮小队 · 战棋对弈大厅'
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
            <button
              id="nav-squad-btn"
              type="button"
              className={`mode-switch-btn ${setupStep === 'squad' ? 'active' : ''}`}
              onClick={() => {
                sfx.playClick();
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
                setSetupStep('mission');
              }}
            >
              🎲 战区抽签开战
            </button>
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
              id="open-codex-setup-btn"
              type="button"
              className="cream-rivet-btn"
              onClick={() => setShowCodex(true)}
            >
              📖 规则速通 ▸
            </button>
          </div>
        </div>

        {/* Show 3-stage wizard stepper when inside Squad or Mission steps */}
        {setupStep !== 'lobby' && (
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
        )}

        {setupStep === 'squad' && (
          <div className="setup-mobile-tabs">
            <button
              type="button"
              className={`mob-tab-btn ${mobileStep1Tab === 'team' ? 'active' : ''}`}
              onClick={() => setMobileStep1Tab('team')}
            >
              1. 选择杀戮小队 ({playerRoster.badgeIcon})
            </button>
            <button
              type="button"
              className={`mob-tab-btn ${
                mobileStep1Tab === 'loadout' ? 'active' : ''
              }`}
              onClick={() => setMobileStep1Tab('loadout')}
            >
              2. 队员与装备配置 ({totalSquadEp}/4EP)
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
                  <div className="lmc-tag">好友切磋 · 同屏对弈 / 4位房号约战</div>
                  <h3>好友对弈擂台</h3>
                </div>
              </div>
              <p className="lmc-desc">
                支持一部设备<strong>面对面双人同屏对弈</strong>（红蓝交替部署与落子、支持议和与投子认负），或创建 <strong>4 位数字房间号</strong> 邀请好友联机切磋！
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
                    setSetupStep('mission');
                  }}
                >
                  ⚔️ 同屏双人对弈 ▸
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
        </main>
      )}

      {/* ==================== VIEW 1: LEFT = SELECT TEAM, RIGHT = OPERATIVES ON TOP + 4EP GEAR BELOW ==================== */}
      {setupStep === 'squad' && (
        <>
          <main className="setup-columns step1-lr-grid">
            {/* LEFT COLUMN: Choose Specific Kill Team */}
            <section
              className={`setup-col ${
                mobileStep1Tab === 'team' ? 'mob-show' : 'mob-hide'
              }`}
            >
              <div className="col-section-banner">
                <span>① 选择具体杀戮小队 · SELECT KILL TEAM</span>
              </div>

              <div className="faction-card-stack">
                {FACTION_GROUPS.map((group) => {
                  const isSelected = selectedFactionId === group.id;
                  const activeGroupRoster = isSelected
                    ? playerRoster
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
                                    selectedRosterId === r.id ? 'active' : ''
                                  }`}
                                  onClick={() => {
                                    sfx.playClick();
                                    setSelectedRosterId(r.id);
                                    const vt = TAC_OPS.find((t) =>
                                      r.archetypes.includes(t.archetype)
                                    );
                                    if (vt) setSelectedTacOpId(vt.id);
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
                    {playerRoster.badgeIcon} {playerRoster.name} · 阵营核心规则
                  </strong>
                </div>
                <p>{playerRoster.factionRuleDesc}</p>
                <div className="kt-coach-note">📖 {playerRoster.tabletopIntro}</div>
              </div>
            </section>

            {/* RIGHT COLUMN: TOP = PER-OPERATIVE CONFIG, BOTTOM = FACTION & UNIVERSAL EQUIPMENT (4 EP) */}
            <section
              className={`setup-col ${
                mobileStep1Tab === 'loadout' ? 'mob-show' : 'mob-hide'
              }`}
            >
              <div className="col-section-banner">
                <span>
                  ② 单队配置：队员武备与挂载在上方 · 阵营与通用装备库在下方（
                  {totalSquadEp}/{MAX_PERSONAL_EP} EP）
                </span>
              </div>

              {/* TOP SECTION (Per User Request #1!): PER-OPERATIVE WEAPONS, PERSONAL WARGEAR & STANCE */}
              <div
                id="squad-loadout-customizer"
                className="setup-config-card squad-customizer-card"
                style={{ marginTop: 0 }}
              >
                <div className="customizer-top-bar">
                  <div>
                    <div className="customizer-title">
                      👥 队员配置（{playerRoster.operatives.length} 名出战特工 · 点击头像查看完整属性卡）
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
                              i < totalSquadEp ? 'used' : ''
                            }`}
                          />
                        ))}
                      </span>
                      <strong>
                        军备 {totalSquadEp}/{MAX_PERSONAL_EP} EP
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
                  {basePlayerRoster.operatives.map((origOp, idx) => {
                    const custOp = playerRoster.operatives[idx] || origOp;
                    const opCfg = activeSquadCustom[origOp.templateId] ?? {};
                    const selectedWepOpt = opCfg.weaponOptionId ?? 'default';
                    const equippedIds = opCfg.personalGearIds ?? [];
                    const initOrder: OrderState = opCfg.initialOrder ?? 'conceal';
                    const weaponOptions = getOperativeWeaponOptions(origOp);
                    const availableGear = getAvailablePersonalWargearForOperative(
                      basePlayerRoster.factionId,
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
                              src={getOperativeDataUrl(custOp, true)}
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
                              ▲ 进攻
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
                                  (totalSquadEp + gItem.epCost >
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

              {/* BOTTOM SECTION: UNIFIED 4 EP EQUIPMENT SHELF (FACTION EXCLUSIVE + UNIVERSAL) */}
              <div className="setup-config-card ep-master-card">
                <div className="eq-sub-block">
                  <div className="eq-sub-header">
                    <span>
                      ⚔️ 【{basePlayerRoster.name.split(' · ')[0]}】阵营专属装备总览（点击可快捷配发给队员）
                    </span>
                    <span className="eq-sub-count">已占 {spentFactionEp} EP</span>
                  </div>

                  <div className="faction-eq-shelf-grid">
                    {factionEquipmentPool.map((fItem) => {
                      const carriers = carrierMapByGearId[fItem.id] ?? [];
                      const isMounted = carriers.length > 0;
                      const cantAfford =
                        !isMounted &&
                        totalSquadEp + fItem.epCost > MAX_PERSONAL_EP;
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
                              阵营专属 · {fItem.epCost} EP
                            </span>
                            {isMounted && (
                              <span className="feq-carrier-tag">
                                ✅ {carriers.map((c) => c.shortName).join(', ')}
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
                      已占 {playerEquipment.length} EP
                    </span>
                  </div>

                  <div className="universal-eq-compact-grid">
                    {EQUIPMENT_CARDS.map((eq) => {
                      const chosen = playerEquipment.includes(eq.id);
                      const cantAfford =
                        !chosen && totalSquadEp + 1 > MAX_PERSONAL_EP;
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
            </section>
          </main>

          {/* STEP 1 FOOTER */}
          <footer className="setup-bottom-bar">
            <div className="squad-preview-header">
              <span>
                小队预览（{playerRoster.name} · {playerRoster.operatives.length}{' '}
                人 · 军备 {totalSquadEp}/{MAX_PERSONAL_EP} EP）——{' '}
                <em>点击任意 Q 版队员查看完整技能卡</em>
              </span>
            </div>

            <div className="squad-preview-strip">
              {playerRoster.operatives.map((op) => {
                const wgTags = getOperativeWargearTags(op);
                const initOrder =
                  activeSquadCustom[op.templateId]?.initialOrder ?? 'conceal';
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
                      {initOrder === 'engage' ? '▲进攻' : '▼隐蔽'}
                    </span>
                    <img
                      src={getOperativeDataUrl(op, true)}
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
          </footer>
        </>
      )}

      {/* ==================== VIEW 2: ROLL MAP & CRIT OP, MATCH CLOCK & PICK TAC OP ==================== */}
      {setupStep === 'mission' && (
        <>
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
                    : mode === 'pvp'
                    ? '同屏双人对弈'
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
            {/* LEFT: Dual D6 Roll Map & Crit Op + Opponent */}
            <section className="setup-col mob-show">
              <div className="col-section-banner">
                <span>① 赛前战区抽签：Roll 杀戮区地图 & Roll 主要任务卡</span>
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
                          <span>1–2：沃库斯帝国废墟</span>
                          <span>3–4：加洛暗黑太空废船</span>
                          <span>5–6：芬里斯冰暴钻井台</span>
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
                          <span>1–2：轨道信号传输 · 3：旗帜宣称</span>
                          <span>4–5：闪电物资夺宝 · 6：核心情报截获</span>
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

              {mode !== 'online_pvp' && (
                <div className="setup-config-card">
                  <div className="config-label-row">
                    <span>
                      🎯 {mode === 'pve' ? '匹配对手阵容与棋力档位' : '2P 红方对战小队'}
                    </span>
                    {mode === 'pve' && (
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
                    )}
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

                  {mode === 'pvp' && (
                    <div className="primary-op-bet-row">
                      <span>🔴 2P 红方机密卡与押注：</span>
                      <div className="diff-pills">
                        {availableEnemyTacOps.map((et) => (
                          <button
                            key={et.id}
                            type="button"
                            className={`mini-pill ${
                              activeEnemyTacOp.id === et.id ? 'active' : ''
                            }`}
                            onClick={() => setEnemyTacOpId(et.id)}
                          >
                            🃏{et.name.slice(0, 4)}
                          </button>
                        ))}
                        {(
                          [
                            ['crit', '主任务'],
                            ['tac', '机密卡'],
                            ['kill', '歼灭'],
                          ] as const
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            className={`mini-pill ${
                              enemyPrimaryOp === val ? 'active' : ''
                            }`}
                            onClick={() => setEnemyPrimaryOp(val)}
                          >
                            🔒{lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* RIGHT: Active Tac Op & Primary Op */}
            <section className="setup-col mob-show">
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
            </section>
          </main>

          {mode !== 'online_pvp' && (
            <footer className="setup-bottom-bar step2-footer-row">
              <button
                type="button"
                className="cream-rivet-btn step2-back-btn"
                onClick={() => {
                  sfx.playClick();
                  setSetupStep('squad');
                }}
              >
                ‹ 上一步：调整队伍与装备
              </button>

              <button
                id="confirm-squad-launch-btn"
                type="button"
                className="kt-yellow-cta launch-btn"
                onClick={() => handleLaunch(false)}
              >
                <span>⚔️ 摆盘入座 · 进入杀戮区开局对弈 ▸</span>
              </button>
            </footer>
          )}
        </>
      )}

      {inspectTemplate && (
        <OperativeDetailModal
          template={inspectTemplate}
          factionLabel={playerRoster.name}
          bannerColor={playerRoster.themeColor}
          teamEquipment={playerEquipment}
          onClose={() => setInspectTemplate(null)}
        />
      )}

      {showCodex && <CodexModal onClose={() => setShowCodex(false)} />}
    </div>
  );
};
