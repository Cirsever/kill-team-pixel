import React, { useEffect, useMemo, useState } from 'react';
import type {
  AiDifficulty,
  CritOpCard,
  EquipmentId,
  FactionGroup,
  GameMode,
  GameState,
  KillzoneMap,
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

type SetupWizardStep = 'squad' | 'mission';

export const SetupScreen: React.FC<SetupScreenProps> = ({ onStartBattleState }) => {
  // 2-Page Guided KT Pre-Battle Wizard: Step 1 = Squad & Equipment (Left/Right), Step 2 = Roll Map/Mission & Pick Tac Op
  const [setupStep, setSetupStep] = useState<SetupWizardStep>('squad');

  const [mode, setMode] = useState<GameMode>('pve');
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

  // Step 2: Tac Op & Secret Primary Bet (actively selected by player!)
  const [selectedTacOpId, setSelectedTacOpId] =
    useState<TacOpCard['id']>('stalk_target');
  const [enemyTacOpId, setEnemyTacOpId] =
    useState<TacOpCard['id']>('central_control');
  const [primaryOp, setPrimaryOp] = useState<PrimaryOpChoice>('crit');
  const [enemyPrimaryOp, setEnemyPrimaryOp] = useState<PrimaryOpChoice>('crit');

  // Step 1: Unified 4 EP Kill Team Equipment Pool (Universal Equipment 1EP each + Faction Equipment 1-2EP each)
  const [playerEquipment, setPlayerEquipment] = useState<EquipmentId[]>([
    'eq_smoke_grenade',
    'eq_purity_talisman',
  ]);
  const [squadCustomByRoster, setSquadCustomByRoster] = useState<
    Record<string, SquadCustomConfig>
  >({});

  // Online Room PVP state
  const [roomHostCode, setRoomHostCode] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [roomStatusMsg, setRoomStatusMsg] = useState<string | null>(null);

  // Mobile sub-tab inside Step 1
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

  // Map faction gear ID -> list of operatives currently carrying it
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

  // Smart Tac Op tactical recommendation based on current Killzone & Crit Op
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

  // Quick 1-click toggle from the Faction Equipment Shelf (auto-assigns to first eligible operative, or unmounts if equipped)
  const handleShelfToggleFactionGear = (gearId: string) => {
    const item = getPersonalWargearById(gearId);
    if (!item) return;

    const currentCarriers = carrierMapByGearId[gearId] ?? [];
    if (currentCarriers.length > 0) {
      // Unmount from its last carrier
      const targetOp = currentCarriers[currentCarriers.length - 1];
      sfx.playClick();
      updateOperativeCustom(targetOp.templateId, (prev) => ({
        ...prev,
        personalGearIds: (prev.personalGearIds ?? []).filter((id) => id !== gearId),
      }));
      return;
    }

    if (totalSquadEp + item.epCost > MAX_PERSONAL_EP) return;

    // Find best eligible operative with < 2 personal items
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

    // Recommended 4 EP combo: 1 signature Universal Equipment + 3 EP Faction Equipment (or 2+2 for Orks with Dynamite!)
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
          personalGearIds: ['sw_frost_stone'], // 1 EP
          initialOrder: 'conceal',
        };
      }
      if (ops[1]) {
        nextCfg[ops[1].templateId] = {
          personalGearIds: ['sw_runic_totem'], // 1 EP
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
    // Ensure total Squad EP stays <= 4 when switching to a roster that had saved faction gear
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

            const syncedState = createInitialGameState({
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
            });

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
    onStartBattleState,
  ]);

  const handleCreateRoom = async () => {
    sfx.playClick();
    setRoomStatusMsg('正在创建战术对战房间...');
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
          `房间已开启！请让对手打开本页面输入房间码【${data.room.code}】加入对战。`
        );
      }
    } catch {
      setRoomStatusMsg('创建房间失败，请检查服务连接。');
    }
  };

  const handleJoinRoom = async () => {
    sfx.playClick();
    const clean = joinCodeInput.trim();
    if (!/^\d{4}$/.test(clean)) {
      setRoomStatusMsg('请输入有效的 4 位数字房间码！');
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
      setRoomStatusMsg('已加入房间！正在等待房主同步杀戮区战场...');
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

    const initialState = createInitialGameState({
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
    });
    onStartBattleState(initialState);
  };

  return (
    <div className="setup-outer-shell">
      {/* ==================== GLOBAL TOP HEADER & KT FLOW STEPPER ==================== */}
      <header className="setup-topbar">
        <div className="setup-crest-row">
          {setupStep === 'mission' && (
            <button
              id="top-back-step1-btn"
              type="button"
              className="cream-rivet-btn step-back-rivet"
              onClick={() => {
                sfx.playClick();
                setSetupStep('squad');
              }}
              title="返回第 1 步修改杀戮小队或装备配点"
            >
              ‹ 返回编队
            </button>
          )}
          <span className="crest-wings">🪽💀🪽</span>
          <h1>
            {setupStep === 'squad'
              ? '第 1 / 2 步 · 选择阵营与军械配装'
              : '第 2 / 2 步 · 战区抽签与战术部署'}
          </h1>
        </div>

        <div className="setup-mode-strip">
          <div className="mode-pill-group">
            <button
              id="mode-pve-btn"
              type="button"
              className={`mode-switch-btn ${mode === 'pve' ? 'active' : ''}`}
              onClick={() => {
                sfx.playClick();
                setMode('pve');
              }}
            >
              🤖 PVE 战术演练
            </button>
            <button
              id="mode-pvp-btn"
              type="button"
              className={`mode-switch-btn ${mode === 'pvp' ? 'active' : ''}`}
              onClick={() => {
                sfx.playClick();
                setMode('pvp');
              }}
            >
              ⚔️ 同屏双人 PVP
            </button>
            <button
              id="mode-online-pvp-btn"
              type="button"
              className={`mode-switch-btn ${
                mode === 'online_pvp' ? 'active' : ''
              }`}
              onClick={() => {
                sfx.playClick();
                setMode('online_pvp');
              }}
            >
              🌐 房间联机 PVP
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
              🎓 新手实战教学关
            </button>
            <button
              type="button"
              className={`coach-toggle-btn ${coachMode ? 'on' : ''}`}
              onClick={() => setCoachMode((v) => !v)}
            >
              {coachMode ? '🧭 引导提示：开' : '🧭 引导提示：关'}
            </button>
            <button
              type="button"
              className="cream-rivet-btn subtle"
              onClick={() => {
                sfx.muted = !soundMuted;
                setSoundMuted(sfx.muted);
              }}
            >
              {soundMuted ? '🔇 静音' : '🔊 音效'}
            </button>
            <button
              id="open-codex-setup-btn"
              type="button"
              className="cream-rivet-btn"
              onClick={() => setShowCodex(true)}
            >
              📖 玩法速通 ▸
            </button>
          </div>
        </div>

        {/* KILL TEAM 3-STAGE PRE-BATTLE PROGRESS STEPPER */}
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
              <strong>① 组建小队与装备配点</strong>
              <small>左选阵营 · 右配阵营与通用装备 (4EP)</small>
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
              <strong>② Roll 战区任务 · 选机密卡</strong>
              <small>投骰抽地图/主任务 · 自选机密战术卡</small>
            </span>
          </button>

          <span className="wiz-arrow">▸</span>

          <div className="kt-wiz-step upcoming">
            <span className="wiz-num">3</span>
            <span className="wiz-txt">
              <strong>③ 掩体部署 · 声明隐蔽/进攻</strong>
              <small>入场摆放站位 · 投先攻骰正式交火</small>
            </span>
          </div>
        </div>

        {/* CONTEXTUAL ONBOARDING GUIDE BANNER */}
        {coachMode && (
          <div className="setup-guide-strip">
            {setupStep === 'squad' ? (
              <span>
                🧭 <strong>第 1 步引导：</strong>先在<strong>【左侧】</strong>点选出战阵营小队，再在<strong>【右侧】</strong>用 <strong>4 点军备配额 (4 EP)</strong> 自由搭配「本队阵营专属装备 + 战区通用装备」与队员主副武器（已为你预置精选推荐配置，新手可直接点右下角<strong>【下一步】</strong>）！
              </span>
            ) : (
              <span>
                🧭 <strong>第 2 步引导：</strong>先在<strong>【左侧】</strong>点击<strong>「🎲 投掷双 D6」</strong>随机抽取本场杀戮区地图与主要任务（6VP），再根据地形在<strong>【右侧】</strong>主动挑选你的<strong>【机密战术卡】</strong>，即可进入战场部署！
              </span>
            )}
          </div>
        )}

        {/* Step 1 Mobile Tabs */}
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
              2. 单队配装 ({totalSquadEp}/{MAX_PERSONAL_EP} EP)
            </button>
          </div>
        )}
      </header>

      {/* ==================== PAGE 1: LEFT = SELECT TEAM, RIGHT = SINGLE-TEAM CONFIG ==================== */}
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

            {/* RIGHT COLUMN: Single-Team Equipment (Faction + Universal 4 EP) & Per-Operative Loadouts */}
            <section
              className={`setup-col ${
                mobileStep1Tab === 'loadout' ? 'mob-show' : 'mob-hide'
              }`}
            >
              <div className="col-section-banner">
                <span>
                  ② 当前队伍配置：阵营装备 + 通用装备 ({totalSquadEp}/
                  {MAX_PERSONAL_EP} EP) & 队员武备
                </span>
              </div>

              {/* Unified 4 EP Equipment Budget Header */}
              <div className="setup-config-card ep-master-card">
                <div className="ep-master-top">
                  <div>
                    <div className="ep-master-title">
                      🎒 小队军备配点池（{basePlayerRoster.name}）
                    </div>
                    <div className="ep-master-sub">
                      参照战锤 KT 规则：每支小队拥有 <strong>4 点装备点数 (4 EP)</strong>，可自由混搭【本队阵营专属装备】与【战区通用装备】！
                    </div>
                  </div>

                  <div className="ep-pips-and-btns">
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
                        已用 {totalSquadEp} / {MAX_PERSONAL_EP} EP
                      </strong>
                    </div>

                    <button
                      id="recommend-gear-btn"
                      type="button"
                      className="mini-pill active"
                      onClick={handleRecommendFull4EpLoadout}
                      title="一键配满 4 EP 推荐组合（保留官方精选主武器）"
                    >
                      ⚡ 一键满配推荐 (4EP)
                    </button>
                    <button
                      id="clear-gear-btn"
                      type="button"
                      className="mini-pill"
                      onClick={handleClearAllEquipment}
                      title="清空全部已选装备，从 0/4 EP 自由手配"
                    >
                      ↺ 清空重配
                    </button>
                  </div>
                </div>

                {/* PART A: FACTION-SPECIFIC EQUIPMENT SHELF */}
                <div className="eq-sub-block">
                  <div className="eq-sub-header">
                    <span>
                      ⚔️ 【{basePlayerRoster.name.split(' · ')[0]}】阵营专属装备（点击可快捷配发给队员，或在下方指定持有人）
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

                {/* PART B: UNIVERSAL TACTICAL EQUIPMENT */}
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

              {/* PART C: PER-OPERATIVE WEAPON LOADOUT, INDIVIDUAL GEAR MOUNTING & INITIAL STANCE */}
              <div
                id="squad-loadout-customizer"
                className="setup-config-card squad-customizer-card"
              >
                <div className="customizer-top-bar">
                  <div>
                    <div className="customizer-title">
                      👥 小队成员逐一配置（{playerRoster.operatives.length} 名特工 · 点击头像看完整数据卡）
                    </div>
                    <div className="customizer-sub">
                      狼群侦察兵与动力甲猎杀群已默认锁定最佳主武备；可按需微调单兵主副武器、指定单兵装备持有人及开局【▼隐蔽 / ▲进攻】姿态
                    </div>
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
                              🎒 单兵挂载阵营装备（最多 2 件）：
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
            </section>
          </main>

          {/* STEP 1 FOOTER: Chibi Squad Preview Strip + Confirm Squad -> Go to Step 2 CTA */}
          <footer className="setup-bottom-bar">
            <div className="squad-preview-header">
              <span>
                小队预览（{playerRoster.name} · {playerRoster.operatives.length}{' '}
                人 · 军备 {totalSquadEp}/{MAX_PERSONAL_EP} EP）——{' '}
                <em>点击任意 Q 版角色卡查看完整技能与装备说明</em>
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
                    title={`查看 ${op.name} 数据卡`}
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
                🛡️ 确认小队与装备配点 · 下一步：Roll 地图与任务卡 ▸
              </span>
            </button>
          </footer>
        </>
      )}

      {/* ==================== PAGE 2: ROLL MAP & CRIT OP, PICK TAC OP & OPPONENT ==================== */}
      {setupStep === 'mission' && (
        <>
          {/* Locked-in Squad Summary Strip at Top of Page 2 */}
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
                  已确认出战小队：{playerRoster.badgeIcon} {playerRoster.name}（
                  {playerRoster.operatives.length} 人）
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

          {/* Online Room PVP Panel on Step 2 if Online PVP mode */}
          {mode === 'online_pvp' && (
            <div className="online-room-bar" style={{ margin: '8px 12px 0' }}>
              <div className="online-room-actions">
                <button
                  id="create-room-btn"
                  type="button"
                  className="ploy-cast-btn"
                  onClick={handleCreateRoom}
                >
                  🏠 作为蓝方房主创建房间（同步当前战区与主任务）
                </button>
                {roomHostCode && (
                  <span className="room-code-badge">房间码：{roomHostCode}</span>
                )}
                <span className="or-divider">或</span>
                <input
                  id="join-room-input"
                  type="text"
                  maxLength={4}
                  placeholder="输入4位房间码"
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
                  🔗 作为红方加入对战
                </button>
              </div>
              {roomStatusMsg && (
                <div className="online-room-status">{roomStatusMsg}</div>
              )}
            </div>
          )}

          <main className="setup-columns step2-lr-grid">
            {/* PAGE 2 LEFT COLUMN: D6 Roll Killzone Map & Crit Op + Opponent Setup */}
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

                <p className="mission-roll-intro">
                  按照战锤 KT 桌面开赛流程：先投骰决定本局战区地形与双方共争的主要任务（满分 6VP），再根据抽出的地形与目标分布去右侧选定你的机密战术卡！
                </p>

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
                  {/* Killzone Map D6 Box */}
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
                            : `待投骰（未投开战自动抽签 · 当前预览 ${getKillzoneDiceBadge(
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

                  {/* Crit Op D6 Box */}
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
                            : `待投骰（未投开战自动抽签 · 当前预览 ${getCritOpDiceBadge(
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

                {/* Optional Manual Card Picker Drawer */}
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

              {/* Opponent Selection Card */}
              {mode !== 'online_pvp' && (
                <div className="setup-config-card">
                  <div className="config-label-row">
                    <span>
                      🎯 {mode === 'pve' ? '敌方 AI 对手小队与难度' : '2P 红方对战小队'}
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
                          新兵演练
                        </button>
                        <button
                          type="button"
                          className={`mini-pill ${
                            aiDifficulty === 'veteran' ? 'active' : ''
                          }`}
                          onClick={() => setAiDifficulty('veteran')}
                        >
                          老兵战术AI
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
                      <span>🔴 2P 红方战术卡与主攻押注：</span>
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

            {/* PAGE 2 RIGHT COLUMN: Actively Choose Secret Tac Op & Primary Op Bet */}
            <section className="setup-col mob-show">
              <div className="col-section-banner">
                <span>② 主动选择我方【机密战术卡 · TAC OP】与主攻押注</span>
              </div>

              <div className="setup-config-card">
                <div className="config-label-row">
                  <span>
                    🃏 我方可选【机密战术卡 · TAC OP】（满分 6VP · 由你主动选定）
                  </span>
                </div>
                <p className="mission-roll-intro" style={{ color: '#cfd8e6' }}>
                  机密战术卡无需投骰！请结合左侧抽出的【{activeKillzone.name}】地形与敌方【{enemyRoster.name}】阵容，选择最容易拿满 6VP 的机密方案：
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

              {/* Next Step Preview Card */}
              <div className="setup-rule-callout">
                <div className="callout-head">
                  <strong>📍 即将进入：战场底线掩体部署 & 隐蔽/进攻声明</strong>
                </div>
                <p>
                  点击下方按钮进入战场后，我方全员默认以<strong>【▼隐蔽状态】</strong>部署在底线 4" 掩体后（彻底防止敌方远程队首轮平地黑枪）；你可在部署区内自由点击摆放站位、逐人声明开局隐蔽或进攻姿态，随后投先攻骰正式交火！
                </p>
              </div>
            </section>
          </main>

          {/* STEP 2 FOOTER */}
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
                ‹ 上一步：调整小队与装备
              </button>

              <button
                id="confirm-squad-launch-btn"
                type="button"
                className="kt-yellow-cta launch-btn"
                onClick={() => handleLaunch(false)}
              >
                <span>⚔️ 完成赛前抽签与战术配置 · 部署进入杀戮区 ▸</span>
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
