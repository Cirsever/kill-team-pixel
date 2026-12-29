import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  EquipmentId,
  FloorLevel,
  FloorViewMode,
  GameState,
  MovePreview,
  OrderState,
  PloyCard,
  TargetingPreview,
  TeamSide,
  UniqueActionDef,
} from './types/game';
import {
  activateOrTogglePloy,
  advanceTurnAfterActivation,
  applyDamageToOperative,
  canOperativeIgnoreHeavyMoveLimit,
  canPerformActionInCounteract,
  checkTriggersAfterMoveOrDoor,
  collectBlastOrTorrentSecondaryTargets,
  commitStrategyPhaseToFirefight,
  computeMatchAdvantage,
  confirmDeploymentPhase,
  confirmInitiativeChoice,
  cycleDeploymentFormation,
  declareOperativeOrder,
  enterGuardOverwatch,
  executeSingleAiActivation,
  finalizeBattle,
  getEffectiveMaxFights,
  getEffectiveMaxShoots,
  getEligibleCounteractOperatives,
  getTotalVp,
  grantOrFlipNobzRiled,
  makeEffect,
  materialiseReserveOperative,
  passCounteractWindow,
  performEquipmentAction,
  performObjectiveMissionAction,
  performUniqueActionImmediate,
  recordOperativeTurnAction,
  repositionDeploymentOperative,
  resignOrDrawMatch,
  resolvePostActionLifecycle,
  rollInitiativeDice,
  setTeamDeploymentOrder,
  switchOperativeBuildingFloor,
  toggleHatchwayDoor,
} from './engine/gameLogic';
import {
  applyClockEventToGameState,
  restoreUndoSnapshot,
} from './engine/chessClock';
import {
  activateRiledIgnoreDamageForShooting,
  applyLuckyGrotToMelee,
  applyLuckyGrotToShooting,
  autoCompleteMeleeDuel,
  computeDefenseParams,
  createMeleePreview,
  createShootingPreview,
  executeMeleeAttackerRoll,
  executeMeleeDefenderRoll,
  executeShootingAttackRoll,
  executeShootingDefenseRoll,
  getBestMeleeWeapon,
  isNobzGrot,
  isNonGrotNob,
  recomputeShootingOutcome,
  resolveMeleeStep,
  rollD6,
  rollDisgustinglyResilientForSequence,
} from './engine/combat';
import {
  describeUnderfootSpot,
  distPoints,
  edgeDistance,
  evaluateShootingTarget,
  getBaseRadiusInches,
  getEnemiesInControlRange,
  getHeavyWeaponRuleType,
  getNearbyClosedOrOpenDoor,
  getObjectiveControlInfo,
  getOperativeFloor,
  isHeavyWeaponBlockedByMove,
  isMoveBlockedByHeavyShot,
  isPointInStorm,
} from './engine/geometry';
import { sfx } from './engine/sfx';
import { SetupScreen } from './components/SetupScreen';
import {
  BattlefieldCanvas,
  type CombatVisualBurstSignal,
} from './components/BattlefieldCanvas';
import { OperativeDetailModal } from './components/OperativeDetailModal';
import {
  OnBoardMeleeDock,
  OnBoardShootingDock,
} from './game/scenes/OnBoardDuelDock';
import { SceneTransitionCurtain } from './game/scenes/SceneTransitionCurtain';
import { InitiativeModal } from './components/InitiativeModal';
import { GuidedTutorialOverlay } from './components/GuidedTutorialOverlay';
import { WargearGuideModal } from './components/WargearGuideModal';
import {
  KtRuleFocusCard,
  KtTermText,
} from './components/KtDatacardSystem';
import {
  TacticalSplitLeftPane,
  TacticalSplitRightPane,
  type TacticalSplitRightTab,
} from './components/TacticalSplitPane';
import {
  type KtGlossaryEntry,
  stripLeadingEmojiNoise,
} from './data/ktGlossary';
import './components/kt-datacard.css';
import { WingedSkullCrest } from './components/ImperialCrests';
import { MatchClockPill } from './components/MatchClockPill';
import {
  MissionIntelModal,
  PloysModal,
} from './components/CardsAndCodexModal';
import { TacticalLibraryModal } from './components/TacticalLibraryModal';
import { LlmAiConfigModal } from './components/LlmAiConfigModal';
import {
  loadLlmAiConfig,
  requestLlmTacticalDecision,
  type LlmAiConfig,
} from './engine/llmAi';
import {
  getEquipmentRichMeta,
  getUniqueActionRichMeta,
} from './data/equipment';
import {
  ENDGAME_PUZZLES,
  QUICK_CHAT_PHRASES,
  getRankInfoFromElo,
  pickAiReplyPhrase,
} from './data/matchmaking';
import {
  COMMANDER_ACCOUNT_STORAGE_KEY,
  LEGACY_PROFILE_STORAGE_KEY,
  buildMatchCosmeticsFromProfile,
  createDefaultCommanderAccount,
  ensureDailyReset,
  getCommanderLevelTitle,
  getXpRequiredForNextLevel,
  mergeAccountProfiles,
  migrateLegacyProfileV1,
  normalizeCommanderAccount,
  settleActivityRewards,
  type ActivitySettlementResult,
  type CommanderAccountProfile,
  type LegacyCommanderProfileV1,
} from './data/commanderProgression';
import {
  BOOTCAMP_STAGES,
  applyBootcampVictoryIfComplete,
  buildBootcampStageState,
  getBootcampStageById,
} from './data/bootcamp';
import { getPedestalStyleById } from './data/cosmetics';
import {
  apiClient,
  platformAudio,
  platformAuth,
  platformStorage,
  platformViewport,
} from './platform';
import { getOperativeDataUrl } from './renderer/pixelSprites';
import {
  readSavedPieceRenderStyle,
  savePieceRenderStyle,
  type PieceRenderStyle,
} from './renderer/tacticalTokenRenderer';
import {
  UI_THEME_CHANGE_EVENT,
  UI_THEME_STORAGE_KEY,
  type UiThemeVariant,
} from './components/UiThemeSwitcher';
import './index.css';

function syncUiThemeQueryParam(theme: UiThemeVariant): void {
  try {
    const loc = globalThis.location;
    const hist = globalThis.history;
    if (!loc?.search || typeof hist?.replaceState !== 'function') return;
    const params = new URLSearchParams(loc.search);
    if (!params.has('ui')) return;
    const nextCode = theme === 'glass' ? 'b' : 'a';
    if (params.get('ui') === nextCode) return;
    params.set('ui', nextCode);
    const query = params.toString();
    const nextUrl = `${loc.pathname}${query ? `?${query}` : ''}${loc.hash ?? ''}`;
    hist.replaceState(hist.state, '', nextUrl);
  } catch {
    // Ignore restricted history APIs (e.g. file://, MiniGame, sandboxed frames)
  }
}

function resolveInitialUiTheme(): UiThemeVariant {
  try {
    const search = globalThis.location?.search ?? '';
    if (search) {
      const uiParam = new URLSearchParams(search).get('ui')?.toLowerCase();
      if (uiParam === 'b' || uiParam === 'glass') return 'glass';
      if (uiParam === 'a' || uiParam === 'arcade') return 'arcade';
    }
  } catch {
    // Ignore restricted location access
  }
  const saved = platformStorage.getItem(UI_THEME_STORAGE_KEY);
  return saved === 'arcade' ? 'arcade' : 'glass';
}

function loadInitialCommanderAccount(): CommanderAccountProfile {
  const storedV2 = platformStorage.getJson<unknown>(
    COMMANDER_ACCOUNT_STORAGE_KEY,
    null
  );
  if (storedV2 && typeof storedV2 === 'object') {
    return ensureDailyReset(normalizeCommanderAccount(storedV2));
  }
  const legacy = platformStorage.getJson<LegacyCommanderProfileV1 | null>(
    LEGACY_PROFILE_STORAGE_KEY,
    null
  );
  if (legacy && typeof legacy === 'object') {
    return ensureDailyReset(migrateLegacyProfileV1(legacy));
  }
  return createDefaultCommanderAccount();
}

function persistCommanderAccountToStorage(profile: CommanderAccountProfile): void {
  platformStorage.setJson(COMMANDER_ACCOUNT_STORAGE_KEY, profile);
  platformStorage.setJson(LEGACY_PROFILE_STORAGE_KEY, {
    elo: profile.stats.elo,
    wins: profile.stats.wins,
    losses: profile.stats.losses,
    draws: profile.stats.draws,
    winStreak: profile.stats.winStreak,
    bestStreak: profile.stats.bestStreak,
    clearedPuzzles: profile.clearedPuzzles,
  });
}

function withBootcampCheck(state: GameState): GameState {
  if (state.bootcampStageId && state.screen === 'battle') {
    return applyBootcampVictoryIfComplete(state);
  }
  return state;
}

export function App() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [uiTheme, setUiTheme] = useState<UiThemeVariant>(() =>
    resolveInitialUiTheme()
  );
  const [showBattleMenu, setShowBattleMenu] = useState(false);
  const [showPloys, setShowPloys] = useState(false);
  const [showMissionIntel, setShowMissionIntel] = useState(false);
  const [showWargearGuide, setShowWargearGuide] = useState(false);
  const [showCodex, setShowCodex] = useState(false);
  const [showLlmConfig, setShowLlmConfig] = useState(false);
  const [llmConfig, setLlmConfig] = useState<LlmAiConfig>(() => loadLlmAiConfig());
  const [showInteractTray, setShowInteractTray] = useState(false);
  const interactRuleScopeKey = `${showInteractTray ? 'open' : 'closed'}_${
    gameState?.selectedOperativeId ?? ''
  }`;
  const [scopedInteractRules, setScopedInteractRules] = useState<{
    key: string;
    stack: KtGlossaryEntry[];
  }>({ key: interactRuleScopeKey, stack: [] });
  const [showSquadDrawer, setShowSquadDrawer] = useState(false);
  const [viewportWidth, setViewportWidth] = useState<number>(() => {
    if (
      typeof globalThis !== 'undefined' &&
      typeof globalThis.innerWidth === 'number' &&
      globalThis.innerWidth > 0
    ) {
      return globalThis.innerWidth;
    }
    return platformViewport.getSize().width;
  });
  const isSplitScreen = viewportWidth >= 640;
  const isDesktopWorkbench = viewportWidth >= 1080;
  const isSplitScreenRef = useRef<boolean>(isSplitScreen);
  useEffect(() => {
    isSplitScreenRef.current = isSplitScreen;
  }, [isSplitScreen]);

  useEffect(() => {
    const syncViewportWidth = () => {
      const nextWidth =
        typeof globalThis !== 'undefined' &&
        typeof globalThis.innerWidth === 'number' &&
        globalThis.innerWidth > 0
          ? globalThis.innerWidth
          : platformViewport.getSize().width;
      setViewportWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    };
    syncViewportWidth();
    const docEl =
      typeof document !== 'undefined' ? document.documentElement : null;
    const unobserve = platformViewport.observeResize(docEl, syncViewportWidth);
    globalThis.addEventListener?.('resize', syncViewportWidth);
    return () => {
      unobserve();
      globalThis.removeEventListener?.('resize', syncViewportWidth);
    };
  }, []);

  const [pieceStyle, setPieceStyle] = useState<PieceRenderStyle>(() =>
    readSavedPieceRenderStyle()
  );
  const handleTogglePieceStyle = useCallback(() => {
    sfx.playClick();
    setPieceStyle((prev) => {
      const next: PieceRenderStyle = prev === 'token' ? 'chibi' : 'token';
      savePieceRenderStyle(next);
      return next;
    });
  }, []);
  const handleSelectPieceStyle = useCallback((next: PieceRenderStyle) => {
    sfx.playClick();
    savePieceRenderStyle(next);
    setPieceStyle(next);
  }, []);

  const [inspectedOpUid, setInspectedOpUid] = useState<string | null>(null);
  const [hoveredOpUid, setHoveredOpUid] = useState<string | null>(null);
  const [splitRightTab, setSplitRightTab] =
    useState<TacticalSplitRightTab>('unit');

  const [minimizeGameOverModal, setMinimizeGameOverModal] = useState(false);
  const [soundMuted, setSoundMuted] = useState(sfx.muted);
  const [bgmMuted, setBgmMuted] = useState<boolean>(sfx.bgmMuted);
  const soundscapeScreen = gameState?.screen ?? 'setup';
  const soundscapePhase = gameState?.phase ?? 'deployment';
  const soundscapeTp = gameState?.turningPoint ?? 1;
  const soundscapeHasDuel = Boolean(
    gameState?.shootingModal || gameState?.meleeModal
  );
  const soundscapeKillzoneId = gameState?.killzone.id ?? null;

  useEffect(() => {
    if (soundscapeScreen !== 'battle') {
      sfx.setMapAudioTheme(null);
      sfx.setSoundscapeState('lobby');
      return;
    }
    sfx.setMapAudioTheme(soundscapeKillzoneId);
    if (soundscapeHasDuel || soundscapeTp >= 4) {
      sfx.setSoundscapeState('battle_duel_or_endgame');
    } else if (soundscapePhase === 'firefight') {
      sfx.setSoundscapeState('battle_firefight');
    } else {
      sfx.setSoundscapeState('battle_deploy');
    }
  }, [
    soundscapeScreen,
    soundscapePhase,
    soundscapeTp,
    soundscapeHasDuel,
    soundscapeKillzoneId,
  ]);

  const prevAudioCueStateRef = useRef<{
    screen: GameState['screen'];
    turningPoint: number;
    phase: GameState['phase'];
    activeTurnSide: GameState['activeTurnSide'];
    winner: GameState['winner'];
    aliveUids: Set<string>;
  } | null>(null);

  useEffect(() => {
    if (!gameState) {
      prevAudioCueStateRef.current = null;
      return;
    }
    const curAliveUids = new Set(
      gameState.operatives.filter((o) => o.hp > 0).map((o) => o.uid)
    );
    const cur = {
      screen: gameState.screen,
      turningPoint: gameState.turningPoint,
      phase: gameState.phase,
      activeTurnSide: gameState.activeTurnSide,
      winner: gameState.winner,
      aliveUids: curAliveUids,
    };
    const prev = prevAudioCueStateRef.current;
    prevAudioCueStateRef.current = cur;
    if (!prev) return;

    if (
      prev.screen === 'battle' &&
      (cur.screen === 'battle' || cur.screen === 'gameover')
    ) {
      const hasNewlyDownOperative = gameState.operatives.some(
        (o) => o.hp <= 0 && prev.aliveUids.has(o.uid)
      );
      if (hasNewlyDownOperative) {
        sfx.playUnitDown();
      }
    }

    if (prev.screen === 'battle' && cur.screen === 'gameover') {
      const isPlayerWin =
        cur.winner === 'player' ||
        gameState.gameOverReason === 'puzzle_solved' ||
        gameState.gameOverReason === 'resign_enemy';
      if (isPlayerWin) {
        sfx.playObjectiveCapture();
      } else {
        sfx.playPhaseTransition();
      }
      return;
    }

    if (prev.screen === 'battle' && cur.screen === 'battle') {
      if (prev.turningPoint !== cur.turningPoint || prev.phase !== cur.phase) {
        sfx.playPhaseTransition();
      } else if (
        cur.phase === 'firefight' &&
        prev.activeTurnSide === 'enemy' &&
        cur.activeTurnSide === 'player'
      ) {
        sfx.playTurnReady();
      }
    }
  }, [gameState]);
  const [combatBurstSignal, setCombatBurstSignal] =
    useState<CombatVisualBurstSignal | null>(null);
  const [sceneCurtain, setSceneCurtain] = useState<{
    active: boolean;
    mode: 'enter_battle' | 'return_camp' | 'switch_scene';
    playerTeamName?: string;
    enemyTeamName?: string;
    killzoneName?: string;
  }>({ active: false, mode: 'enter_battle' });
  const burstSeqRef = useRef<number>(1);

  const interactRuleStack =
    scopedInteractRules.key === interactRuleScopeKey
      ? scopedInteractRules.stack
      : [];
  const activeInteractRule =
    interactRuleStack.length > 0
      ? interactRuleStack[interactRuleStack.length - 1]
      : null;

  const handleSelectInteractTerm = useCallback(
    (entry: KtGlossaryEntry) => {
      setScopedInteractRules((prev) => {
        const current = prev.key === interactRuleScopeKey ? prev.stack : [];
        const top = current.length > 0 ? current[current.length - 1] : null;
        if (top && top.id === entry.id) {
          return { key: interactRuleScopeKey, stack: [] };
        }
        return { key: interactRuleScopeKey, stack: [...current, entry] };
      });
    },
    [interactRuleScopeKey]
  );

  const handleInteractRuleBack = useCallback(() => {
    setScopedInteractRules((prev) => {
      const current = prev.key === interactRuleScopeKey ? prev.stack : [];
      return {
        key: interactRuleScopeKey,
        stack: current.length > 1 ? current.slice(0, -1) : [],
      };
    });
  }, [interactRuleScopeKey]);

  const handleInteractRuleClose = useCallback(() => {
    setScopedInteractRules({ key: interactRuleScopeKey, stack: [] });
  }, [interactRuleScopeKey]);

  // Sync Dual UI Style (Version A: arcade | Version B: glass) across Lobby & Battle
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-ui-theme', uiTheme);
      document.documentElement.setAttribute('data-kt-ui', uiTheme);
    }
    platformStorage.setItem(UI_THEME_STORAGE_KEY, uiTheme);
  }, [uiTheme]);

  useEffect(() => {
    const onThemeEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<unknown>).detail;
      if (detail === 'arcade' || detail === 'glass') {
        setUiTheme((prev) => (prev === detail ? prev : detail));
      }
    };
    globalThis.addEventListener?.(UI_THEME_CHANGE_EVENT, onThemeEvent);
    return () => {
      globalThis.removeEventListener?.(UI_THEME_CHANGE_EVENT, onThemeEvent);
    };
  }, []);

  const handleSelectUiTheme = useCallback((next: UiThemeVariant) => {
    sfx.playClick();
    setUiTheme(next);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-ui-theme', next);
      document.documentElement.setAttribute('data-kt-ui', next);
    }
    platformStorage.setItem(UI_THEME_STORAGE_KEY, next);
    syncUiThemeQueryParam(next);
    if (typeof CustomEvent !== 'undefined') {
      globalThis.dispatchEvent?.(
        new CustomEvent(UI_THEME_CHANGE_EVENT, { detail: next })
      );
    }
  }, []);

  // Commander Account v2 Profile & Reward Settlement State
  const [accountProfile, setAccountProfile] = useState<CommanderAccountProfile>(
    () => loadInitialCommanderAccount()
  );
  const latestAccountRef = useRef<CommanderAccountProfile>(accountProfile);

  // Chess / Go Competitive Match State: Undo Stack, 3-Stage Byo-yomi Clock, Quick Chat, Puzzle Hint & ELO Settlement
  const [undoStack, setUndoStack] = useState<GameState[]>([]);
  const [undosRemaining, setUndosRemaining] = useState<number>(2);
  const [showQuickChat, setShowQuickChat] = useState<boolean>(false);
  const [showPuzzleHint, setShowPuzzleHint] = useState<boolean>(false);
  const [eloDeltaSummary, setEloDeltaSummary] = useState<{
    beforeElo: number;
    afterElo: number;
    delta: number;
    danLabel: string;
    title: string;
    badgeIcon: string;
  } | null>(null);
  const [rewardSummary, setRewardSummary] = useState<{
    beforeLevel: number;
    result: ActivitySettlementResult;
  } | null>(null);

  const lastPushedVersionRef = useRef<number>(0);
  const recordedGameOverRef = useRef<boolean>(false);
  const latestGameStateRef = useRef<GameState | null>(null);

  useEffect(() => {
    latestGameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    latestAccountRef.current = accountProfile;
  }, [accountProfile]);

  const handleAccountProfileChange = useCallback(
    (next: CommanderAccountProfile) => {
      const normalized = ensureDailyReset(normalizeCommanderAccount(next));
      latestAccountRef.current = normalized;
      persistCommanderAccountToStorage(normalized);
      setAccountProfile(normalized);
    },
    []
  );

  // Bootstrap platform safe-area CSS vars, WebAudio gesture unlock, and WeChat/Web auth session on mount
  useEffect(() => {
    platformViewport.installSafeAreaCssVars();
    platformAudio.unlockOnFirstGesture();

    let cancelled = false;
    void (async () => {
      const session = await platformAuth.bootstrapFromUrlOrWx(
        latestAccountRef.current
      );
      if (cancelled) return;

      let merged = latestAccountRef.current;
      let changed = false;

      if (
        session.authMode !== 'guest' &&
        (merged.uid !== session.uid ||
          merged.authMode !== session.authMode ||
          (session.accountHandle &&
            merged.accountHandle !== session.accountHandle))
      ) {
        merged = {
          ...merged,
          uid: session.uid,
          authMode: session.authMode,
          accountHandle: session.accountHandle ?? merged.accountHandle,
          nickname: session.nickname || merged.nickname,
        };
        changed = true;
      }

      if (session.authMode !== 'guest') {
        const cloudRes =
          await platformAuth.fetchCloudProfile<CommanderAccountProfile>(
            session.uid
          );
        if (cancelled) return;
        if (cloudRes.ok && cloudRes.data) {
          const normalizedRemote = normalizeCommanderAccount(cloudRes.data);
          merged = ensureDailyReset(
            mergeAccountProfiles(merged, normalizedRemote)
          );
          changed = true;
        }
      }

      if (changed && !cancelled) {
        latestAccountRef.current = merged;
        persistCommanderAccountToStorage(merged);
        setAccountProfile(merged);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleStartBattle = useCallback((initialState: GameState) => {
    const profile = latestAccountRef.current;
    const cosmetics =
      initialState.cosmetics ??
      buildMatchCosmeticsFromProfile(
        profile,
        initialState.player.roster.factionId
      );

    let tutorial = initialState.tutorial;
    if (initialState.bootcampStageId) {
      tutorial = {
        active: true,
        step: 1,
        completedSteps: [],
      };
    } else if (
      profile.tutorialSkippedByVeteran ||
      platformStorage.getItem('kt_tutorial_dismissed') === '1'
    ) {
      tutorial = {
        active: false,
        step: initialState.tutorial?.step ?? 4,
        completedSteps: initialState.tutorial?.completedSteps ?? [1, 2, 3],
      };
    }

    const prepared: GameState = {
      ...initialState,
      cosmetics,
      tutorial,
    };

    lastPushedVersionRef.current = prepared.stateVersion;
    recordedGameOverRef.current = false;
    setUndoStack([]);
    setUndosRemaining(prepared.isRankedMatch ? 2 : 99);
    setEloDeltaSummary(null);
    setRewardSummary(null);
    setShowQuickChat(false);
    setShowBattleMenu(false);
    setSoundMuted(sfx.muted);
    setBgmMuted(sfx.bgmMuted);
    setShowPuzzleHint(false);
    setMinimizeGameOverModal(false);
    setInspectedOpUid(null);
    setHoveredOpUid(null);
    setSplitRightTab('unit');
    setSceneCurtain({
      active: true,
      mode: 'enter_battle',
      playerTeamName: prepared.player.roster.name.split(' · ')[0],
      enemyTeamName: prepared.enemy.roster.name.split(' · ')[0],
      killzoneName: prepared.killzone.name,
    });
    setGameState(prepared);
  }, []);

  const pushUndoSnapshot = useCallback((snapshot: GameState | null) => {
    if (!snapshot || snapshot.mode === 'online_pvp' || snapshot.screen !== 'battle') {
      return;
    }
    setUndoStack((prev) => [
      ...prev.slice(-5),
      {
        ...snapshot,
        actionMode: 'idle',
        selectedUniqueActionId: null,
        shootingModal: null,
        meleeModal: null,
      },
    ]);
  }, []);

  const handleUndoMove = useCallback(() => {
    sfx.playClick();
    setShowInteractTray(false);
    setShowQuickChat(false);
    setUndoStack((prevStack) => {
      if (prevStack.length === 0) return prevStack;
      const restored = prevStack[prevStack.length - 1];
      setUndosRemaining((rem) =>
        restored.isRankedMatch ? Math.max(0, rem - 1) : rem
      );
      setGameState((cur) => restoreUndoSnapshot(restored, cur?.stateVersion));
      return prevStack.slice(0, -1);
    });
  }, []);

  const handleSendQuickChat = useCallback((phrase: string) => {
    sfx.playClick();
    setShowQuickChat(false);
    setShowBattleMenu(false);
    setGameState((prev) => {
      if (!prev) return prev;
      const actingSide: TeamSide =
        prev.mode === 'pvp'
          ? prev.activeTurnSide
          : prev.mode === 'online_pvp'
          ? prev.onlineRole ?? 'player'
          : 'player';
      const speaker =
        actingSide === 'player'
          ? `蓝方 · ${prev.player.roster.name.split(' · ')[0]}`
          : `红方 · ${prev.enemy.roster.name.split(' · ')[0]}`;
      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        chatBubble: {
          side: actingSide,
          speakerName: speaker,
          text: phrase,
          createdAt: Date.now(),
        },
      };
    });

    // Witty AI Opponent Quick-Chat Reply in PVE!
    globalThis.setTimeout(() => {
      setGameState((prev) => {
        if (!prev || prev.mode !== 'pve' || prev.screen !== 'battle') return prev;
        const reply = pickAiReplyPhrase(phrase, prev.activeTurnSide);
        return {
          ...prev,
          chatBubble: {
            side: 'enemy',
            speakerName: `红方 · ${prev.enemy.roster.name.split(' · ')[0]}`,
            text: reply,
            createdAt: Date.now(),
          },
        };
      });
    }, 1250);
  }, []);

  // Auto-hide floating quick-chat bubble after 3.8s
  useEffect(() => {
    if (!gameState?.chatBubble) return;
    const t = globalThis.setTimeout(() => {
      setGameState((prev) =>
        prev && prev.chatBubble ? { ...prev, chatBubble: null } : prev
      );
    }, 3800);
    return () => globalThis.clearTimeout(t);
  }, [gameState?.chatBubble]);

  // Auto-clear floating AI turn toast after 3.4s so stale banners never linger over the map
  useEffect(() => {
    if (!gameState?.aiBanner) return;
    const t = globalThis.setTimeout(() => {
      setGameState((prev) =>
        prev && prev.aiBanner ? { ...prev, aiBanner: null } : prev
      );
    }, 3400);
    return () => globalThis.clearTimeout(t);
  }, [gameState?.aiBanner]);

  // 3-Stage Chess/Go Clock Engine: Step Time (60s/90s) -> Reserve Bank (180s/300s) -> Mandatory 10s Blitz!
  const clockEnabled =
    gameState?.clockConfig?.enabled ?? (gameState?.turnClockSeconds ?? 0) > 0;
  const clockStepSec =
    gameState?.clockConfig?.stepSeconds ?? gameState?.turnClockSeconds ?? 60;
  const clockReserveSec = gameState?.clockConfig?.reserveSeconds ?? 180;
  const clockBlitzSec = gameState?.clockConfig?.blitzSeconds ?? 10;
  const clockCfg = {
    enabled: clockEnabled,
    stepSeconds: clockStepSec,
    reserveSeconds: clockReserveSec,
    blitzSeconds: clockBlitzSec,
  };
  const clockActive =
    Boolean(gameState) &&
    gameState?.screen === 'battle' &&
    gameState?.phase === 'firefight' &&
    clockEnabled &&
    clockStepSec > 0 &&
    !gameState?.shootingModal &&
    !gameState?.meleeModal &&
    !(gameState?.mode === 'pve' && gameState?.activeTurnSide === 'enemy');

  const clockTurnKey = `${gameState?.turningPoint ?? 0}_${
    gameState?.activeTurnSide ?? ''
  }_${gameState?.selectedOperativeId ?? ''}_${
    gameState?.isCounteractWindow ? 'c' : 'n'
  }`;

  const handleClockTickEvent = useCallback(
    (action: 'burn_reserve' | 'enter_blitz' | 'blitz_timeout') => {
      setGameState((prev) =>
        prev
          ? applyClockEventToGameState(prev, action, clockReserveSec, clockBlitzSec)
          : prev
      );
    },
    [clockReserveSec, clockBlitzSec]
  );

  // Record Commander Account Rewards, ELO, Level/XP, Daily Chests & Cloud Sync once on Game Over
  useEffect(() => {
    if (!gameState || gameState.screen !== 'gameover') {
      return;
    }
    if (recordedGameOverRef.current) return;

    const snapshot = gameState;
    const tid = globalThis.setTimeout(() => {
      if (recordedGameOverRef.current) return;
      recordedGameOverRef.current = true;

      const beforeAccount = ensureDailyReset(latestAccountRef.current);
      const pVp = getTotalVp(snapshot.player);
      const eVp = getTotalVp(snapshot.enemy);
      const reason = snapshot.gameOverReason;
      const outcome: 'win' | 'loss' | 'draw' =
        snapshot.winner === 'player'
          ? 'win'
          : snapshot.winner === 'enemy'
          ? 'loss'
          : snapshot.winner === 'draw'
          ? 'draw'
          : reason === 'puzzle_solved' || reason === 'resign_enemy'
          ? 'win'
          : reason === 'puzzle_failed' || reason === 'resign_player'
          ? 'loss'
          : reason === 'agreed_draw'
          ? 'draw'
          : pVp > eVp
          ? 'win'
          : pVp < eVp
          ? 'loss'
          : 'draw';

      const enemyKills = snapshot.operatives.filter(
        (o) => o.side === 'enemy' && o.hp <= 0
      ).length;

      const kind = snapshot.bootcampStageId
        ? 'bootcamp'
        : snapshot.puzzleMeta
        ? 'puzzle'
        : 'match';

      const settlement = settleActivityRewards(beforeAccount, {
        kind,
        outcome,
        mode: snapshot.mode,
        aiDifficulty: snapshot.aiDifficulty,
        isRankedMatch: snapshot.isRankedMatch,
        turningPoint: snapshot.turningPoint,
        playerVp: pVp,
        enemyKills,
        gameOverReason: reason,
        puzzleId: snapshot.puzzleMeta?.id,
        bootcampStageId: snapshot.bootcampStageId,
      });

      const nextAccount = settlement.profile;
      latestAccountRef.current = nextAccount;
      persistCommanderAccountToStorage(nextAccount);
      setAccountProfile(nextAccount);
      setRewardSummary({
        beforeLevel: beforeAccount.level,
        result: settlement,
      });

      const shouldShowElo =
        (kind === 'match' && snapshot.mode !== 'pvp' && snapshot.isRankedMatch) ||
        (kind === 'puzzle' && settlement.eloDelta !== 0);
      if (shouldShowElo) {
        const nextRank = getRankInfoFromElo(nextAccount.stats.elo);
        setEloDeltaSummary({
          beforeElo: beforeAccount.stats.elo,
          afterElo: nextAccount.stats.elo,
          delta: settlement.eloDelta,
          danLabel: nextRank.danLabel,
          title: nextRank.title,
          badgeIcon: nextRank.badgeIcon,
        });
      }

      void platformAuth.syncProfileToCloud(nextAccount).catch(() => {});
    }, 0);

    return () => globalThis.clearTimeout(tid);
  }, [gameState]);

  // Sync Online Room PVP State (Push local updates when stateVersion increments)
  useEffect(() => {
    const st = latestGameStateRef.current;
    if (!st || st.mode !== 'online_pvp' || !st.roomCode) {
      return;
    }
    if (st.stateVersion > lastPushedVersionRef.current) {
      lastPushedVersionRef.current = st.stateVersion;
      void apiClient
        .pushRoomState(st.roomCode, {
          ...st,
          onlineRole: undefined,
        } as unknown as Record<string, unknown>)
        .catch(() => {});
    }
  }, [gameState?.mode, gameState?.roomCode, gameState?.stateVersion]);

  // Poll remote updates cleanly on roomCode without tearing down timer every turn/hover
  const onlineMode = gameState?.mode;
  const onlineRoomCode = gameState?.roomCode;
  useEffect(() => {
    if (onlineMode !== 'online_pvp' || !onlineRoomCode) {
      return;
    }
    const pollId = globalThis.setInterval(async () => {
      try {
        const res = await apiClient.getRoom(onlineRoomCode);
        const remote = res.ok
          ? (res.data?.room?.gameState as GameState | undefined)
          : undefined;
        if (remote && remote.stateVersion > lastPushedVersionRef.current) {
          lastPushedVersionRef.current = remote.stateVersion;
          setGameState((prev) =>
            prev
              ? {
                  ...remote,
                  mode: 'online_pvp',
                  onlineRole: prev.onlineRole,
                  roomCode: prev.roomCode,
                }
              : prev
          );
        }
      } catch {
        // Ignore transient network hiccup
      }
    }, 850);

    return () => globalThis.clearInterval(pollId);
  }, [onlineMode, onlineRoomCode]);

  // Automatic PVE AI Turn Execution when activeTurnSide === 'enemy' in Firefight
  useEffect(() => {
    if (!gameState) return;
    if (
      gameState.screen !== 'battle' ||
      gameState.mode !== 'pve' ||
      gameState.phase !== 'firefight' ||
      !gameState.strategyInfo.decided ||
      gameState.activeTurnSide !== 'enemy' ||
      gameState.shootingModal ||
      gameState.meleeModal
    ) {
      return;
    }

    let cancelled = false;
    const timer = globalThis.setTimeout(async () => {
      if (cancelled) return;
      let llmNote: string | null = null;
      let llmMaterialiseUid: string | null = null;
      if (llmConfig.enabled) {
        const decision = await requestLlmTacticalDecision(gameState, llmConfig);
        if (cancelled) return;
        if (decision) {
          llmNote = `🤖 [${llmConfig.model}] ${decision.reason}`;
          if (decision.action === 'materialise' && decision.actorUid) {
            llmMaterialiseUid = decision.actorUid;
          }
        }
      }
      sfx.playMove();
      setGameState((prev) => {
        if (
          !prev ||
          prev.activeTurnSide !== 'enemy' ||
          prev.screen !== 'battle' ||
          prev.phase !== 'firefight' ||
          prev.shootingModal ||
          prev.meleeModal
        ) {
          return prev;
        }
        let working = prev;
        if (llmMaterialiseUid) {
          working = materialiseReserveOperative(working, llmMaterialiseUid);
        }
        const next = withBootcampCheck(executeSingleAiActivation(working, true));
        if (llmNote) {
          return {
            ...next,
            aiBanner: llmNote,
            battleLog: [...next.battleLog, llmNote].slice(-40),
          };
        }
        return next;
      });
    }, 520);

    return () => {
      cancelled = true;
      globalThis.clearTimeout(timer);
    };
  }, [gameState, llmConfig]);

  // Defensive Lifecycle Watchdog: guarantee zero soft-lock if all units on a side die or selected unit has 0 HP
  useEffect(() => {
    if (!gameState) return;
    if (
      gameState.screen !== 'battle' ||
      gameState.phase !== 'firefight' ||
      gameState.shootingModal ||
      gameState.meleeModal
    ) {
      return;
    }
    const aliveP = gameState.operatives.filter(
      (o) => o.side === 'player' && o.hp > 0
    ).length;
    const aliveE = gameState.operatives.filter(
      (o) => o.side === 'enemy' && o.hp > 0
    ).length;
    const sel = gameState.operatives.find(
      (o) => o.uid === gameState.selectedOperativeId
    );
    if (aliveP === 0 || aliveE === 0) {
      const tid = globalThis.setTimeout(() => {
        setGameState((prev) =>
          prev && prev.screen === 'battle'
            ? prev.bootcampStageId
              ? applyBootcampVictoryIfComplete(prev)
              : finalizeBattle(prev)
            : prev
        );
      }, 0);
      return () => globalThis.clearTimeout(tid);
    }
    if (sel && sel.hp <= 0) {
      const deadSelUid = sel.uid;
      const tid = globalThis.setTimeout(() => {
        setGameState((prev) =>
          prev && prev.screen === 'battle'
            ? withBootcampCheck(resolvePostActionLifecycle(prev, deadSelUid))
            : prev
        );
      }, 0);
      return () => globalThis.clearTimeout(tid);
    }
  }, [gameState]);

  // Advance tutorial step helper
  const markTutorialStep = (st: GameState, stepDone: number): GameState => {
    if (st.bootcampStageId) return st;
    if (!st.tutorial?.active) return st;
    if (st.tutorial.completedSteps.includes(stepDone)) return st;
    const completed = [...st.tutorial.completedSteps, stepDone];
    const nextStep = Math.min(4, Math.max(st.tutorial.step, stepDone + 1));
    const finishedAll = completed.length >= 3;
    if (finishedAll) {
      platformStorage.setItem('kt_tutorial_dismissed', '1');
    }
    return {
      ...st,
      tutorial: {
        active: !finishedAll,
        step: nextStep,
        completedSteps: completed,
      },
      battleLog: finishedAll
        ? [
            ...st.battleLog,
            '🎓 恭喜完成全部实战教学步骤！你已掌握无网格走位、隐蔽/交战命令与四步投骰结算，现在自由指挥小队夺胜吧！',
          ]
        : st.battleLog,
    };
  };

  const handleSelectOperative = useCallback((uid: string) => {
    sfx.playClick();
    setShowInteractTray(false);

    if (isSplitScreenRef.current) {
      const snap = latestGameStateRef.current;
      if (!snap) return;
      const op = snap.operatives.find((o) => o.uid === uid);
      if (!op) return;
      if (op.hp <= 0) {
        setInspectedOpUid(uid);
        setSplitRightTab('unit');
        return;
      }

      if (snap.phase === 'deployment') {
        const deployer = snap.deployingSide ?? 'player';
        if (op.side !== deployer) {
          setInspectedOpUid(uid);
          setSplitRightTab('unit');
          return;
        }
        setInspectedOpUid(null);
        setSplitRightTab('unit');
        setGameState((prev) =>
          prev
            ? {
                ...prev,
                selectedOperativeId: uid,
                actionMode: 'idle',
              }
            : prev
        );
        return;
      }

      if (snap.phase === 'strategy') {
        setInspectedOpUid(uid);
        setSplitRightTab('unit');
        return;
      }

      if (snap.isCounteractWindow) {
        const eligibleOps = getEligibleCounteractOperatives(
          snap,
          snap.activeTurnSide
        );
        const eligible = eligibleOps.some((e) => e.uid === uid);
        if (!eligible) {
          setInspectedOpUid(uid);
          setSplitRightTab('unit');
          return;
        }
        setInspectedOpUid(null);
        setSplitRightTab('unit');
        setGameState((prev) =>
          prev
            ? {
                ...prev,
                selectedOperativeId: uid,
                actionMode: 'idle',
                operatives: prev.operatives.map((o) =>
                  o.uid === uid
                    ? {
                        ...o,
                        ap: 1,
                        maxAp: 1,
                        isCounteracting: true,
                        hasMovedThisActivation: false,
                        hasDashedThisActivation: false,
                        hasShotHeavyThisActivation: false,
                        heavyShotRuleThisActivation: null,
                        shootCountThisActivation: 0,
                        fightCountThisActivation: 0,
                      }
                    : {
                        ...o,
                        isCounteracting: false,
                        ap: o.activatedThisTurn ? 0 : o.ap,
                      }
                ),
              }
            : prev
        );
        return;
      }

      const currentOp = snap.operatives.find(
        (o) => o.uid === snap.selectedOperativeId
      );
      const midActivation =
        currentOp &&
        currentOp.hp > 0 &&
        currentOp.side === snap.activeTurnSide &&
        !currentOp.activatedThisTurn &&
        currentOp.ap < currentOp.maxAp;

      if (
        (midActivation && uid !== currentOp.uid) ||
        op.side !== snap.activeTurnSide ||
        op.activatedThisTurn
      ) {
        setInspectedOpUid(uid);
        setSplitRightTab('unit');
        return;
      }

      setInspectedOpUid(null);
      setSplitRightTab('unit');
      setGameState((prev) =>
        prev
          ? {
              ...prev,
              selectedOperativeId: uid,
              actionMode: 'idle',
              selectedWeaponId: null,
              selectedUniqueActionId: null,
            }
          : prev
      );
      return;
    }

    setGameState((prev) => {
      if (!prev) return prev;
      const op = prev.operatives.find((o) => o.uid === uid);
      if (!op || op.hp <= 0) return prev;

      if (prev.phase === 'deployment') {
        const deployer = prev.deployingSide ?? 'player';
        if (op.side === deployer) {
          return {
            ...prev,
            selectedOperativeId: uid,
            actionMode: 'idle',
          };
        }
        return { ...prev, inspectOperativeId: uid };
      }

      if (prev.phase === 'strategy') {
        return { ...prev, inspectOperativeId: uid };
      }

      // In Counteract window, allow switching between eligible counteract operatives of activeTurnSide!
      if (prev.isCounteractWindow) {
        const eligibleOps = getEligibleCounteractOperatives(prev, prev.activeTurnSide);
        const eligible = eligibleOps.some((e) => e.uid === uid);
        if (eligible) {
          return {
            ...prev,
            selectedOperativeId: uid,
            actionMode: 'idle',
            operatives: prev.operatives.map((o) =>
              o.uid === uid
                ? {
                    ...o,
                    ap: 1,
                    maxAp: 1,
                    isCounteracting: true,
                    hasMovedThisActivation: false,
                    hasDashedThisActivation: false,
                    hasShotHeavyThisActivation: false,
                    heavyShotRuleThisActivation: null,
                    shootCountThisActivation: 0,
                    fightCountThisActivation: 0,
                  }
                : { ...o, isCounteracting: false, ap: o.activatedThisTurn ? 0 : o.ap }
            ),
          };
        }
        return { ...prev, inspectOperativeId: uid };
      }

      const currentOp = prev.operatives.find(
        (o) => o.uid === prev.selectedOperativeId
      );
      const midActivation =
        currentOp &&
        currentOp.hp > 0 &&
        currentOp.side === prev.activeTurnSide &&
        !currentOp.activatedThisTurn &&
        currentOp.ap < currentOp.maxAp;

      if (midActivation && uid !== currentOp.uid) {
        return { ...prev, inspectOperativeId: uid };
      }

      if (op.side !== prev.activeTurnSide || op.activatedThisTurn) {
        return { ...prev, inspectOperativeId: uid };
      }

      return {
        ...prev,
        selectedOperativeId: uid,
        actionMode: 'idle',
        selectedWeaponId: null,
        selectedUniqueActionId: null,
      };
    });
  }, []);

  const handleDeclareOrder = (uid: string, nextOrder: OrderState) => {
    sfx.playStanceChange(nextOrder);
    setGameState((prev) => {
      if (!prev) return prev;
      const updated =
        prev.phase === 'deployment' ? prev : markTutorialStep(prev, 2);
      return declareOperativeOrder(updated, uid, nextOrder);
    });
  };

  const handleToggleOrder = () => {
    if (!gameState || !gameState.selectedOperativeId) return;
    const op = gameState.operatives.find(
      (o) => o.uid === gameState.selectedOperativeId
    );
    if (!op || op.hp <= 0) return;
    const nextOrder: OrderState = op.order === 'engage' ? 'conceal' : 'engage';
    handleDeclareOrder(op.uid, nextOrder);
  };

  const commitMoveWithMode = (
    preview: MovePreview,
    explicitMode?: 'move' | 'dash' | 'fall_back' | 'charge'
  ) => {
    if (!preview.valid) return;
    const stBefore = latestGameStateRef.current;
    pushUndoSnapshot(stBefore);
    const movingOp = stBefore?.selectedOperativeId
      ? stBefore.operatives.find((o) => o.uid === stBefore.selectedOperativeId)
      : undefined;
    const prevFloor =
      stBefore && movingOp
        ? getOperativeFloor(movingOp, stBefore.killzone)
        : undefined;
    const nextFloor =
      stBefore && movingOp
        ? getOperativeFloor(
            {
              ...movingOp,
              x: preview.destX,
              y: preview.destY,
              elevation: preview.destElevation,
            },
            stBefore.killzone
          )
        : undefined;
    if (prevFloor !== undefined && nextFloor !== undefined && prevFloor !== nextFloor) {
      sfx.playClimbVantage();
    } else {
      sfx.playMove();
    }
    setGameState((prev) => {
      if (!prev || !prev.selectedOperativeId) return prev;
      const op = prev.operatives.find((o) => o.uid === prev.selectedOperativeId);
      if (!op) return prev;

      const mode = explicitMode ?? prev.actionMode;
      const apCost = mode === 'fall_back' ? 2 : 1;
      if (op.ap < apCost) return prev;

      const facing = preview.destX >= op.x ? 'right' : 'left';
      const actionName =
        mode === 'charge'
          ? '冲锋'
          : mode === 'dash'
          ? '冲刺'
          : mode === 'fall_back'
          ? '战术撤退'
          : '机动移动';
      const fromFloor = getOperativeFloor(op, prev.killzone);
      const floorLogNote = preview.isTwoStoryBuildingAtDest
        ? preview.destElevation === 2
          ? ' (攀上▲2F二层高台)'
          : ' (进入🏠1F一层室内)'
        : '';

      let nextState: GameState = markTutorialStep(prev, 1);
      nextState = {
        ...nextState,
        stateVersion: nextState.stateVersion + 1,
        actionMode: mode === 'charge' ? 'fight' : 'idle',
        lastMoveTrace: {
          side: op.side,
          opUid: op.uid,
          opName: op.template.shortName,
          fromX: op.x,
          fromY: op.y,
          toX: preview.destX,
          toY: preview.destY,
          fromFloor,
          toFloor: preview.destElevation,
          actionLabel: actionName,
          movedAt: Date.now(),
        },
        operatives: nextState.operatives.map((o) =>
          o.uid === op.uid
            ? {
                ...o,
                x: preview.destX,
                y: preview.destY,
                elevation: preview.destElevation,
                ap: o.ap - apCost,
                onGuard: false,
                facing,
                orderDeclaredThisActivation: true,
                hasMovedThisActivation:
                  mode === 'move' || mode === 'fall_back'
                    ? true
                    : o.hasMovedThisActivation,
                hasDashedThisActivation:
                  mode === 'dash' ? true : o.hasDashedThisActivation,
                hasChargedThisTurn:
                  mode === 'charge' ? true : o.hasChargedThisTurn,
                actionsPerformedThisTurn: recordOperativeTurnAction(
                  o,
                  mode === 'charge'
                    ? 'charge'
                    : mode === 'dash'
                    ? 'dash'
                    : mode === 'fall_back'
                    ? 'fall_back'
                    : 'move'
                ),
                chargeRemainingInches:
                  mode === 'charge'
                    ? Math.max(
                        0,
                        Math.round(
                          (o.template.move +
                            2 +
                            ((o.side === 'player'
                              ? nextState.player
                              : nextState.enemy
                            ).activePloys.includes('ploy_savage_fury')
                              ? 1
                              : 0) -
                            preview.totalInches) *
                            10
                        ) / 10
                      )
                    : o.chargeRemainingInches,
              }
            : o
        ),
        battleLog: [
          ...nextState.battleLog,
          `🥾【${op.template.shortName}】${actionName} ${preview.totalInches}"${floorLogNote}${
            preview.inStorm ? ' (踏入6"风暴圈)' : ''
          }。`,
        ],
      };

      nextState = checkTriggersAfterMoveOrDoor(nextState, op.uid);
      return withBootcampCheck(resolvePostActionLifecycle(nextState, op.uid));
    });
  };

  const handleCommitMove = (preview: MovePreview) => {
    commitMoveWithMode(preview);
  };

  const handleDirectCommitSpatialMove = (
    actionKind: 'move' | 'dash' | 'fall_back',
    preview: MovePreview
  ) => {
    commitMoveWithMode(preview, actionKind);
  };

  const handleDirectShootEnemy = (
    targetUid: string,
    weaponId: string,
    preview: TargetingPreview,
    flipToEngage: boolean
  ) => {
    sfx.playClick();
    setGameState((prev) => {
      if (!prev || !prev.selectedOperativeId) return prev;
      let working = prev;
      let shooter = working.operatives.find(
        (o) => o.uid === working.selectedOperativeId
      );
      if (!shooter || shooter.hp <= 0) return prev;

      if (flipToEngage && shooter.order === 'conceal') {
        working = declareOperativeOrder(
          markTutorialStep(working, 2),
          shooter.uid,
          'engage'
        );
        shooter = working.operatives.find((o) => o.uid === shooter!.uid);
      }

      const defender = working.operatives.find((o) => o.uid === targetUid);
      if (!shooter || !defender || shooter.ap < 1) return prev;

      const weapon =
        shooter.template.weapons.find((w) => w.id === weaponId) ||
        shooter.template.weapons.find((w) => w.type === 'ranged');
      if (!weapon) return prev;

      if (shooter.order === 'conceal' && !weapon.rules.includes('silent')) {
        return prev;
      }

      const extraPlasmaAp =
        weapon.isPlasma && shooter.shootCountThisActivation >= 1 ? 1 : 0;
      const apCost = 1 + extraPlasmaAp;
      if (shooter.ap < apCost) return prev;

      const atkTeam = shooter.side === 'player' ? working.player : working.enemy;
      const defTeam = defender.side === 'player' ? working.player : working.enemy;

      const seq = createShootingPreview(
        shooter,
        defender,
        weapon,
        preview,
        apCost,
        atkTeam,
        defTeam,
        working.operatives,
        working.zoneTokens
      );

      return {
        ...working,
        stateVersion: working.stateVersion + 1,
        selectedWeaponId: weapon.id,
        shootingModal: seq,
      };
    });
  };

  const handleDirectChargeEnemy = (
    targetUid: string,
    landingPreview: MovePreview,
    flipToEngage: boolean
  ) => {
    if (!landingPreview.valid) return;
    const stBefore = latestGameStateRef.current;
    pushUndoSnapshot(stBefore);
    const chargingOp = stBefore?.selectedOperativeId
      ? stBefore.operatives.find((o) => o.uid === stBefore.selectedOperativeId)
      : undefined;
    const prevFloor =
      stBefore && chargingOp
        ? getOperativeFloor(chargingOp, stBefore.killzone)
        : undefined;
    const nextFloor =
      stBefore && chargingOp
        ? getOperativeFloor(
            {
              ...chargingOp,
              x: landingPreview.destX,
              y: landingPreview.destY,
              elevation: landingPreview.destElevation,
            },
            stBefore.killzone
          )
        : undefined;
    if (prevFloor !== undefined && nextFloor !== undefined && prevFloor !== nextFloor) {
      sfx.playClimbVantage();
    } else {
      sfx.playMove();
    }
    setGameState((prev) => {
      if (!prev || !prev.selectedOperativeId) return prev;
      let working = prev;
      let op = working.operatives.find(
        (o) => o.uid === working.selectedOperativeId
      );
      if (!op || op.hp <= 0 || op.ap < 1) return prev;

      if (flipToEngage && op.order === 'conceal') {
        working = declareOperativeOrder(
          markTutorialStep(working, 2),
          op.uid,
          'engage'
        );
        op = working.operatives.find((o) => o.uid === op!.uid);
        if (!op) return prev;
      }

      const facing = landingPreview.destX >= op.x ? 'right' : 'left';
      const fromFloor = getOperativeFloor(op, working.killzone);
      const floorLogNote = landingPreview.isTwoStoryBuildingAtDest
        ? landingPreview.destElevation === 2
          ? ' (攀上▲2F二层高台)'
          : ' (进入🏠1F一层室内)'
        : '';

      let nextState: GameState = markTutorialStep(working, 1);
      nextState = {
        ...nextState,
        stateVersion: nextState.stateVersion + 1,
        actionMode: 'fight',
        lastMoveTrace: {
          side: op.side,
          opUid: op.uid,
          opName: op.template.shortName,
          fromX: op.x,
          fromY: op.y,
          toX: landingPreview.destX,
          toY: landingPreview.destY,
          fromFloor,
          toFloor: landingPreview.destElevation,
          actionLabel: '冲锋',
          movedAt: Date.now(),
        },
        operatives: nextState.operatives.map((o) =>
          o.uid === op!.uid
            ? {
                ...o,
                x: landingPreview.destX,
                y: landingPreview.destY,
                elevation: landingPreview.destElevation,
                ap: o.ap - 1,
                onGuard: false,
                facing,
                orderDeclaredThisActivation: true,
                hasChargedThisTurn: true,
                actionsPerformedThisTurn: recordOperativeTurnAction(o, 'charge'),
                chargeRemainingInches: Math.max(
                  0,
                  Math.round(
                    (o.template.move +
                      2 +
                      ((o.side === 'player'
                        ? nextState.player
                        : nextState.enemy
                      ).activePloys.includes('ploy_savage_fury')
                        ? 1
                        : 0) -
                      landingPreview.totalInches) *
                      10
                  ) / 10
                ),
              }
            : o
        ),
        battleLog: [
          ...nextState.battleLog,
          `⚡【${op.template.shortName}】冲锋 ${landingPreview.totalInches}"${floorLogNote}，切入敌军 1" 控制范围！`,
        ],
      };

      nextState = checkTriggersAfterMoveOrDoor(nextState, op.uid);

      // If charger survived triggers, has AP >= 1, and can Fight target immediately, pop open OnBoardMeleeDock preview!
      const chargerNow = nextState.operatives.find((o) => o.uid === op!.uid);
      const targetNow = nextState.operatives.find((o) => o.uid === targetUid);
      if (
        chargerNow &&
        targetNow &&
        chargerNow.hp > 0 &&
        targetNow.hp > 0 &&
        chargerNow.ap >= 1 &&
        chargerNow.fightCountThisActivation < getEffectiveMaxFights(chargerNow) &&
        canPerformActionInCounteract(chargerNow, 'fight') &&
        getOperativeFloor(chargerNow, nextState.killzone) ===
          getOperativeFloor(targetNow, nextState.killzone) &&
        edgeDistance(chargerNow, targetNow) <= 1.05
      ) {
        const meleeWep = getBestMeleeWeapon(chargerNow);
        if (meleeWep) {
          const atkTeam =
            chargerNow.side === 'player' ? nextState.player : nextState.enemy;
          const defTeam =
            targetNow.side === 'player' ? nextState.player : nextState.enemy;
          const duel = createMeleePreview(
            chargerNow,
            targetNow,
            meleeWep,
            atkTeam,
            defTeam,
            nextState.operatives,
            nextState.zoneTokens
          );
          return withBootcampCheck({
            ...nextState,
            meleeModal: duel,
          });
        }
      }

      return withBootcampCheck(resolvePostActionLifecycle(nextState, op.uid));
    });
  };

  const handleShootingVisualBurst = useCallback(
    (kind: 'fire' | 'impact', isCrit: boolean) => {
      const st = latestGameStateRef.current;
      const sm = st?.shootingModal;
      if (!sm) return;
      const netDmg = Math.max(
        0,
        sm.totalDamage - sm.drSavedDamage - (sm.riledIgnoredDamage ?? 0)
      );
      burstSeqRef.current += 1;
      setCombatBurstSignal({
        seq: burstSeqRef.current,
        attackerUid: sm.attackerId,
        defenderUid: sm.defenderId,
        weaponName: sm.weapon.name,
        isPlasma: Boolean(sm.weapon.isPlasma),
        isMelee: false,
        isCrit,
        damageText:
          kind === 'impact' ? (netDmg > 0 ? `-${netDmg}` : '🛡️ 0') : undefined,
      });
    },
    []
  );

  const handleMeleeVisualBurst = useCallback(
    (kind: 'strike' | 'parry', isCrit: boolean) => {
      const st = latestGameStateRef.current;
      const mm = st?.meleeModal;
      if (!mm) return;
      const isDefActing = mm.activeTurn === 'defender';
      burstSeqRef.current += 1;
      setCombatBurstSignal({
        seq: burstSeqRef.current,
        attackerUid: isDefActing ? mm.defenderId : mm.attackerId,
        defenderUid: isDefActing ? mm.attackerId : mm.defenderId,
        isMelee: true,
        isCrit,
        damageText:
          kind === 'parry' ? '🛡️ 招架!' : isCrit ? '💥 暴击!' : undefined,
      });
    },
    []
  );

  // ==================== 4-STEP SHOOTING HANDLERS ====================
  const handleSelectShootTarget = (targetUid: string, preview: TargetingPreview) => {
    sfx.playClick();
    setGameState((prev) => {
      if (!prev || !prev.selectedOperativeId) return prev;
      const shooter = prev.operatives.find(
        (o) => o.uid === prev.selectedOperativeId
      );
      const defender = prev.operatives.find((o) => o.uid === targetUid);
      if (!shooter || !defender || shooter.ap < 1) return prev;

      const weapon =
        shooter.template.weapons.find((w) => w.id === prev.selectedWeaponId) ||
        shooter.template.weapons.find((w) => w.type === 'ranged');
      if (!weapon) return prev;

      if (shooter.order === 'conceal' && !weapon.rules.includes('silent')) {
        return prev;
      }

      const extraPlasmaAp =
        weapon.isPlasma && shooter.shootCountThisActivation >= 1 ? 1 : 0;
      const apCost = 1 + extraPlasmaAp;
      if (shooter.ap < apCost) return prev;

      const atkTeam = shooter.side === 'player' ? prev.player : prev.enemy;
      const defTeam = defender.side === 'player' ? prev.player : prev.enemy;

      // Step 1: Open target confirmation & expected dice preview WITHOUT spending AP yet!
      const seq = createShootingPreview(
        shooter,
        defender,
        weapon,
        preview,
        apCost,
        atkTeam,
        defTeam,
        prev.operatives,
        prev.zoneTokens
      );

      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        shootingModal: seq,
      };
    });
  };

  const handleCancelShootPreview = () => {
    sfx.playClick();
    setGameState((prev) =>
      prev ? { ...prev, shootingModal: null } : prev
    );
  };

  const handleConfirmLockShoot = () => {
    pushUndoSnapshot(gameState);
    setGameState((prev) => {
      if (!prev || !prev.shootingModal) return prev;
      const seq = prev.shootingModal;
      if (seq.stage !== 'confirm_target') return prev;
      const shooter = prev.operatives.find((o) => o.uid === seq.attackerId);
      const defender = prev.operatives.find((o) => o.uid === seq.defenderId);
      if (!shooter || !defender || shooter.ap < seq.apCost) {
        return { ...prev, shootingModal: null };
      }

      const nextOrder: OrderState = seq.weapon.rules.includes('silent')
        ? shooter.order
        : 'engage';

      const updatedOps = prev.operatives.map((o) =>
        o.uid === shooter.uid
          ? {
              ...o,
              ap: o.ap - seq.apCost,
              order: nextOrder,
              orderDeclaredThisActivation: true,
              shootCountThisActivation: seq.isBlastSecondary
                ? o.shootCountThisActivation
                : o.shootCountThisActivation + 1,
              hasShotHeavyThisActivation:
                o.hasShotHeavyThisActivation ||
                Boolean(getHeavyWeaponRuleType(seq.weapon)),
              heavyShotRuleThisActivation:
                getHeavyWeaponRuleType(seq.weapon) ??
                o.heavyShotRuleThisActivation ??
                null,
              actionsPerformedThisTurn: seq.isBlastSecondary
                ? o.actionsPerformedThisTurn
                : recordOperativeTurnAction(o, 'shoot'),
              facing: (defender.x >= shooter.x ? 'right' : 'left') as 'left' | 'right',
            }
          : o
      );

      if (prev.fastDiceMode) {
        sfx.playDiceClatter(seq.expectedAttackDice + seq.expectedDefenseDice);
        const updatedShooter = updatedOps.find((o) => o.uid === shooter.uid)!;
        const atkTeam = shooter.side === 'player' ? prev.player : prev.enemy;
        const defTeam = defender.side === 'player' ? prev.player : prev.enemy;
        const atkRolled = executeShootingAttackRoll(
          { ...seq, stage: 'roll_attack' },
          updatedShooter,
          defender,
          atkTeam,
          defTeam,
          updatedOps,
          prev.zoneTokens
        );
        const defSettled = executeShootingDefenseRoll(
          atkRolled,
          defender,
          atkTeam,
          defTeam,
          prev.zoneTokens
        );
        return {
          ...prev,
          stateVersion: prev.stateVersion + 1,
          actionMode: 'idle',
          operatives: updatedOps,
          shootingModal: defSettled,
        };
      }

      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        actionMode: 'idle',
        operatives: updatedOps,
        shootingModal: {
          ...seq,
          stage: 'roll_attack',
        },
      };
    });
  };

  const handleRollAttackDice = () => {
    setGameState((prev) => {
      if (!prev || !prev.shootingModal) return prev;
      const seq = prev.shootingModal;
      const attacker = prev.operatives.find((o) => o.uid === seq.attackerId);
      const defender = prev.operatives.find((o) => o.uid === seq.defenderId);
      if (!attacker || !defender) return prev;

      const atkTeam = attacker.side === 'player' ? prev.player : prev.enemy;
      const defTeam = defender.side === 'player' ? prev.player : prev.enemy;

      const rolled = executeShootingAttackRoll(
        seq,
        attacker,
        defender,
        atkTeam,
        defTeam,
        prev.operatives,
        prev.zoneTokens
      );
      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        shootingModal: rolled,
      };
    });
  };

  const handleRollDefenseDice = () => {
    setGameState((prev) => {
      if (!prev || !prev.shootingModal) return prev;
      const seq = prev.shootingModal;
      const attacker = prev.operatives.find((o) => o.uid === seq.attackerId);
      const defender = prev.operatives.find((o) => o.uid === seq.defenderId);
      if (!attacker || !defender) return prev;

      const atkTeam = attacker.side === 'player' ? prev.player : prev.enemy;
      const defTeam = defender.side === 'player' ? prev.player : prev.enemy;

      const settled = executeShootingDefenseRoll(
        seq,
        defender,
        atkTeam,
        defTeam,
        prev.zoneTokens
      );
      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        shootingModal: settled,
      };
    });
  };

  const handleFlipNobzEngageAndRileShooting = (
    side: 'attacker' | 'defender',
    flipToEngage: boolean,
    gainRiled: boolean
  ) => {
    sfx.playStormOrBuff();
    setGameState((prev) => {
      if (!prev || !prev.shootingModal) return prev;
      const seq = prev.shootingModal;
      const targetUid = side === 'attacker' ? seq.attackerId : seq.defenderId;
      const res = grantOrFlipNobzRiled(prev, targetUid, {
        flipToEngage,
        grantRiled: gainRiled,
        sourceLabel: side === 'attacker' ? '抓取攻击骰' : '抓取防御骰',
      });
      return {
        ...res.nextState,
        shootingModal: {
          ...seq,
          riledGainedInAction:
            side === 'defender' && res.gainedRiled ? true : seq.riledGainedInAction,
        },
      };
    });
  };

  const handleTriggerRiledIgnoreShooting = () => {
    setGameState((prev) => {
      if (!prev || !prev.shootingModal) return prev;
      const seq = prev.shootingModal;
      const defender = prev.operatives.find((o) => o.uid === seq.defenderId);
      if (!defender) return prev;
      const nextSeq = activateRiledIgnoreDamageForShooting(seq, defender);
      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        shootingModal: nextSeq,
      };
    });
  };

  const handleTriggerLuckyGrotShooting = (side: 'attacker' | 'defender') => {
    setGameState((prev) => {
      if (!prev || !prev.shootingModal) return prev;
      const seq = prev.shootingModal;
      const attacker = prev.operatives.find((o) => o.uid === seq.attackerId);
      const defender = prev.operatives.find((o) => o.uid === seq.defenderId);
      if (!attacker || !defender) return prev;
      const actingOp = side === 'attacker' ? attacker : defender;
      const isActingEnemy = actingOp.side === 'enemy';
      const actingTeam = isActingEnemy ? prev.enemy : prev.player;
      if (
        !isNobzGrot(actingOp) ||
        actingTeam.cp < 1 ||
        actingTeam.activePloys.includes('ploy_nobz_lucky_grot')
      ) {
        return prev;
      }
      const nextTeam = {
        ...actingTeam,
        cp: actingTeam.cp - 1,
        activePloys: [...actingTeam.activePloys, 'ploy_nobz_lucky_grot'],
      };
      const nextPlayer = isActingEnemy ? prev.player : nextTeam;
      const nextEnemy = isActingEnemy ? nextTeam : prev.enemy;
      const nextSeq = applyLuckyGrotToShooting(
        seq,
        side,
        actingOp,
        attacker.side === 'player' ? nextPlayer : nextEnemy,
        defender.side === 'player' ? nextPlayer : nextEnemy,
        defender
      );
      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        player: nextPlayer,
        enemy: nextEnemy,
        shootingModal: nextSeq,
        battleLog: [
          ...prev.battleLog,
          `🍀【${actingOp.template.shortName}】发动【走运的屁精 Lucky Grot】(-1 CP)，改骰并丢弃未命中骰！`,
        ].slice(-40),
      };
    });
  };

  const handleRerollAttackDie = (dieId: string) => {
    sfx.playRerollDie();
    setGameState((prev) => {
      if (!prev || !prev.shootingModal) return prev;
      const seq = prev.shootingModal;
      const attacker = prev.operatives.find((o) => o.uid === seq.attackerId);
      const defender = prev.operatives.find((o) => o.uid === seq.defenderId);
      if (!attacker || !defender) return prev;

      const isPlayer = attacker.side === 'player';
      const team = isPlayer ? prev.player : prev.enemy;
      const oppTeam = isPlayer ? prev.enemy : prev.player;
      if (!team.freeRerollAvailable && team.cp < 1) return prev;

      const newVal = rollD6();
      const rawStatus =
        newVal >= seq.expectedCrit
          ? 'crit'
          : newVal >= seq.expectedHit
          ? 'normal'
          : 'fail';
      const rerollStatus = (
        seq.targeting.obscured && rawStatus === 'crit' ? 'normal' : rawStatus
      ) as 'crit' | 'normal' | 'fail';

      const updatedDice = seq.attackDice.map((d) =>
        d.id === dieId
          ? {
              ...d,
              value: newVal,
              rerolled: true,
              status: rerollStatus,
            }
          : d
      );

      const nextTeam = {
        ...team,
        cp: team.freeRerollAvailable ? team.cp : team.cp - 1,
        freeRerollAvailable: false,
      };

      // Update piercing_crit_1 expectation via computeDefenseParams if rerolling during 'roll_defense'!
      const hasCritNow = updatedDice.some((d) => d.status === 'crit');
      let nextExpectedDef = seq.expectedDefenseDice;
      let nextPiercing = seq.piercingApplied;
      if (seq.stage === 'roll_defense') {
        const defParams = computeDefenseParams(
          defender,
          seq.weapon,
          seq.targeting,
          oppTeam,
          prev.zoneTokens,
          hasCritNow
        );
        nextExpectedDef = defParams.numDefDice;
        nextPiercing = defParams.piercingApplied;
      }

      let nextModal: typeof seq = {
        ...seq,
        attackDice: updatedDice,
        attackerRerolled: true,
        expectedDefenseDice: nextExpectedDef,
        piercingApplied: nextPiercing,
        summaryLines: [
          ...seq.summaryLines,
          `🎲 发动【指令重投】：攻击骰重投出 ${newVal} 点${
            seq.targeting.obscured && rawStatus === 'crit' ? '（遮蔽降级为普通命中）' : ''
          }！`,
        ],
      };

      if (seq.stage === 'settled') {
        nextModal = recomputeShootingOutcome(
          nextModal,
          defender,
          nextTeam,
          oppTeam
        );
        nextModal = rollDisgustinglyResilientForSequence(
          nextModal,
          defender,
          oppTeam
        );
      }

      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        player: isPlayer ? nextTeam : prev.player,
        enemy: !isPlayer ? nextTeam : prev.enemy,
        shootingModal: nextModal,
      };
    });
  };

  const handleRerollDefenseDie = (dieId: string) => {
    sfx.playRerollDie();
    setGameState((prev) => {
      if (!prev || !prev.shootingModal) return prev;
      const seq = prev.shootingModal;
      const attacker = prev.operatives.find((o) => o.uid === seq.attackerId);
      const defender = prev.operatives.find((o) => o.uid === seq.defenderId);
      if (!attacker || !defender) return prev;

      const isPlayer = defender.side === 'player';
      const team = isPlayer ? prev.player : prev.enemy;
      const oppTeam = isPlayer ? prev.enemy : prev.player;
      if (!team.freeRerollAvailable && team.cp < 1) return prev;

      const newVal = rollD6();
      const updatedDef = seq.defenseDice.map((d) =>
        d.id === dieId
          ? {
              ...d,
              value: newVal,
              rerolled: true,
              status: (newVal === 6
                ? 'crit'
                : newVal >= seq.expectedSave
                ? 'normal'
                : 'fail') as typeof d.status,
            }
          : d
      );

      const nextTeam = {
        ...team,
        cp: team.freeRerollAvailable ? team.cp : team.cp - 1,
        freeRerollAvailable: false,
      };

      let recomputed = recomputeShootingOutcome(
        {
          ...seq,
          defenseDice: updatedDef,
          defenderRerolled: true,
          summaryLines: [
            ...seq.summaryLines,
            `🛡️ 防御方【指令重投】：护甲骰重投出 ${newVal} 点！`,
          ],
        },
        defender,
        oppTeam,
        nextTeam
      );
      recomputed = rollDisgustinglyResilientForSequence(
        recomputed,
        defender,
        nextTeam
      );

      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        player: isPlayer ? nextTeam : prev.player,
        enemy: !isPlayer ? nextTeam : prev.enemy,
        shootingModal: recomputed,
      };
    });
  };

  const handleConfirmShooting = () => {
    setGameState((prev) => {
      if (!prev || !prev.shootingModal) return prev;
      const seq = prev.shootingModal;
      sfx.playShoot(Boolean(seq.weapon.isPlasma));
      const attacker = prev.operatives.find((o) => o.uid === seq.attackerId);
      const defender = prev.operatives.find((o) => o.uid === seq.defenderId);
      if (!attacker || !defender) return { ...prev, shootingModal: null };

      const finalDmg = Math.max(
        0,
        seq.totalDamage - seq.drSavedDamage - (seq.riledIgnoredDamage ?? 0)
      );
      const stunHit = seq.weapon.rules.includes('stun') && seq.finalCritHits > 0;

      let cur: GameState = {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        shootingModal: null,
        aiBanner: null,
        operatives: prev.operatives.map((o) =>
          o.uid === defender.uid && seq.ironHaloSaved > 0
            ? { ...o, ironHaloUsed: true }
            : o
        ),
        effects: [
          ...prev.effects,
          makeEffect({
            type: 'beam',
            x: attacker.x,
            y: attacker.y,
            targetX: defender.x,
            targetY: defender.y,
            color: seq.weapon.isPlasma ? '#5ce1ff' : '#ffd54f',
          }),
        ],
        battleLog: [
          ...prev.battleLog,
          `🔫【${attacker.template.shortName}】以【${seq.weapon.name}】射击【${
            defender.template.shortName
          }】，造成 ${finalDmg} 点伤害${
            seq.drSavedDamage > 0 ? ` (顽强免伤抵消 ${seq.drSavedDamage} 点)` : ''
          }${
            (seq.riledIgnoredDamage ?? 0) > 0
              ? ` (激怒1D6免伤 ${seq.riledIgnoredDamage} 点)`
              : ''
          }！`,
        ],
      };

      cur = applyDamageToOperative(
        cur,
        defender.uid,
        finalDmg,
        attacker.uid,
        stunHit,
        {
          spentRiledInAction: Boolean(seq.riledSpentInAction),
          gainedRiledInAction: Boolean(seq.riledGainedInAction),
          isCritOrDevastatingOnly: (seq.riledEligibleNormalDamage ?? 0) === 0,
        }
      ).nextState;

      const blastQueue: NonNullable<GameState['pendingShootingQueue']> = [];
      if (
        !seq.isBlastSecondary &&
        (seq.weapon.rules.includes('blast_2') ||
          seq.weapon.rules.includes('torrent_2'))
      ) {
        const attackerNow =
          cur.operatives.find((o) => o.uid === attacker.uid) || attacker;
        const secondaries = collectBlastOrTorrentSecondaryTargets(
          cur,
          attackerNow,
          defender,
          seq.weapon
        );
        for (const sec of secondaries) {
          blastQueue.push({
            attackerId: attackerNow.uid,
            defenderId: sec.target.uid,
            weaponId: seq.weapon.id,
            isBlastSecondary: true,
            resumeAiActorId: seq.resumeAiActorId,
          });
        }
      }

      if (attacker.side === 'player') {
        cur = markTutorialStep(cur, 3);
      }

      const fullQueue = [...blastQueue, ...(cur.pendingShootingQueue ?? [])];
      while (fullQueue.length > 0) {
        const nextQueued = fullQueue.shift()!;
        const qAtk = cur.operatives.find((o) => o.uid === nextQueued.attackerId);
        const qDef = cur.operatives.find((o) => o.uid === nextQueued.defenderId);
        if (!qAtk || qAtk.hp <= 0 || !qDef || qDef.hp <= 0) continue;
        const qWeapon =
          qAtk.template.weapons.find((w) => w.id === nextQueued.weaponId) ||
          seq.weapon;
        const isQueuedBlast = qWeapon.rules.includes('blast_2');
        const qPrev = evaluateShootingTarget(
          qAtk,
          qDef,
          qWeapon,
          cur.killzone,
          cur.operatives,
          cur.zoneTokens,
          isQueuedBlast
            ? {
                ignoreConcealCoverRestriction: true,
                ignoreHeavyMoveLimit: true,
                ignoreCounteractRepeatLock: true,
                blastOrigin: { x: defender.x, y: defender.y },
              }
            : {
                ignoreHeavyMoveLimit: true,
                ignoreCounteractRepeatLock: true,
              }
        );
        if (!qPrev.valid) continue;
        const qAtkTeam = qAtk.side === 'player' ? cur.player : cur.enemy;
        const qDefTeam = qDef.side === 'player' ? cur.player : cur.enemy;
        const baseSeq = createShootingPreview(
          qAtk,
          qDef,
          qWeapon,
          qPrev,
          0,
          qAtkTeam,
          qDefTeam,
          cur.operatives,
          cur.zoneTokens,
          nextQueued.resumeAiActorId
        );
        let prepared = executeShootingAttackRoll(
          {
            ...baseSeq,
            stage: 'roll_attack',
            isBlastSecondary: nextQueued.isBlastSecondary,
            summaryLines: [
              isQueuedBlast
                ? `💥「爆破 2"」独立溅射结算：波及【${qDef.template.shortName}】！`
                : `🔥「洪流 2"」锥形喷射结算：波及【${qDef.template.shortName}】！`,
              ...baseSeq.summaryLines,
            ],
          },
          qAtk,
          qDef,
          qAtkTeam,
          qDefTeam,
          cur.operatives,
          cur.zoneTokens
        );
        if (cur.fastDiceMode) {
          prepared = executeShootingDefenseRoll(
            prepared,
            qDef,
            qAtkTeam,
            qDefTeam,
            cur.zoneTokens
          );
        }
        return {
          ...cur,
          shootingModal: prepared,
          pendingShootingQueue: fullQueue,
        };
      }

      return withBootcampCheck(
        resolvePostActionLifecycle(
          { ...cur, pendingShootingQueue: [] },
          attacker.uid,
          seq.resumeAiActorId
        )
      );
    });
  };

  // ==================== 4-STEP MELEE HANDLERS ====================
  const handleSelectFightTarget = (targetUid: string) => {
    sfx.playClick();
    setGameState((prev) => {
      if (!prev || !prev.selectedOperativeId) return prev;
      const attacker = prev.operatives.find(
        (o) => o.uid === prev.selectedOperativeId
      );
      const defender = prev.operatives.find((o) => o.uid === targetUid);
      if (!attacker || !defender || attacker.ap < 1) return prev;

      const weapon = getBestMeleeWeapon(attacker);
      const atkTeam = attacker.side === 'player' ? prev.player : prev.enemy;
      const defTeam = defender.side === 'player' ? prev.player : prev.enemy;

      // Step 1: Open melee target confirmation & expected dice preview WITHOUT spending AP yet!
      const duel = createMeleePreview(
        attacker,
        defender,
        weapon,
        atkTeam,
        defTeam,
        prev.operatives,
        prev.zoneTokens
      );

      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        meleeModal: duel,
      };
    });
  };

  const handleCancelMeleePreview = () => {
    sfx.playClick();
    setGameState((prev) => (prev ? { ...prev, meleeModal: null } : prev));
  };

  const handleConfirmLockMelee = () => {
    pushUndoSnapshot(gameState);
    setGameState((prev) => {
      if (!prev || !prev.meleeModal) return prev;
      const duel = prev.meleeModal;
      if (duel.stage !== 'confirm_target') return prev;
      const attacker = prev.operatives.find((o) => o.uid === duel.attackerId);
      const defender = prev.operatives.find((o) => o.uid === duel.defenderId);
      if (!attacker || !defender || attacker.ap < 1) {
        return { ...prev, meleeModal: null };
      }

      const updatedOps = prev.operatives.map((o) =>
        o.uid === attacker.uid
          ? {
              ...o,
              ap: o.ap - 1,
              order: 'engage' as const,
              fightCountThisActivation: o.fightCountThisActivation + 1,
              actionsPerformedThisTurn: recordOperativeTurnAction(o, 'fight'),
              facing: (defender.x >= attacker.x ? 'right' : 'left') as 'left' | 'right',
            }
          : o
      );

      if (prev.fastDiceMode) {
        sfx.playDiceClatter(duel.atkExpectedDice + duel.defExpectedDice);
        const updatedAttacker = updatedOps.find((o) => o.uid === attacker.uid)!;
        const atkTeam = attacker.side === 'player' ? prev.player : prev.enemy;
        const defTeam = defender.side === 'player' ? prev.player : prev.enemy;
        const atkRolled = executeMeleeAttackerRoll(
          { ...duel, stage: 'roll_attacker' },
          updatedAttacker,
          defender,
          atkTeam,
          defTeam,
          updatedOps,
          prev.zoneTokens
        );
        const defRolled = executeMeleeDefenderRoll(
          atkRolled,
          updatedAttacker,
          defender,
          atkTeam,
          defTeam,
          updatedOps,
          prev.zoneTokens
        );
        return {
          ...prev,
          stateVersion: prev.stateVersion + 1,
          actionMode: 'idle',
          operatives: updatedOps,
          meleeModal: defRolled,
        };
      }

      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        actionMode: 'idle',
        operatives: updatedOps,
        meleeModal: {
          ...duel,
          stage: 'roll_attacker',
        },
      };
    });
  };

  const handleRollMeleeAttacker = () => {
    setGameState((prev) => {
      if (!prev || !prev.meleeModal) return prev;
      const duel = prev.meleeModal;
      const attacker = prev.operatives.find((o) => o.uid === duel.attackerId);
      const defender = prev.operatives.find((o) => o.uid === duel.defenderId);
      if (!attacker || !defender) return prev;

      const atkTeam = attacker.side === 'player' ? prev.player : prev.enemy;
      const defTeam = defender.side === 'player' ? prev.player : prev.enemy;

      const nextDuel = executeMeleeAttackerRoll(
        duel,
        attacker,
        defender,
        atkTeam,
        defTeam,
        prev.operatives,
        prev.zoneTokens
      );
      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        meleeModal: nextDuel,
      };
    });
  };

  const handleRollMeleeDefender = () => {
    setGameState((prev) => {
      if (!prev || !prev.meleeModal) return prev;
      const duel = prev.meleeModal;
      const attacker = prev.operatives.find((o) => o.uid === duel.attackerId);
      const defender = prev.operatives.find((o) => o.uid === duel.defenderId);
      if (!attacker || !defender) return prev;

      const atkTeam = attacker.side === 'player' ? prev.player : prev.enemy;
      const defTeam = defender.side === 'player' ? prev.player : prev.enemy;

      const nextDuel = executeMeleeDefenderRoll(
        duel,
        attacker,
        defender,
        atkTeam,
        defTeam,
        prev.operatives,
        prev.zoneTokens
      );
      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        meleeModal: nextDuel,
      };
    });
  };

  const handlePlayerChooseMeleeDie = useCallback(
    (dieId: string, action: 'strike' | 'parry') => {
      if (action === 'strike') sfx.playSlash();
      else sfx.playParry();

      setGameState((prev) => {
        if (!prev || !prev.meleeModal) return prev;
        const duel = prev.meleeModal;
        const attacker = prev.operatives.find((o) => o.uid === duel.attackerId);
        const defender = prev.operatives.find((o) => o.uid === duel.defenderId);
        if (!attacker || !defender) return prev;

        const atkTeam = attacker.side === 'player' ? prev.player : prev.enemy;
        const defTeam = defender.side === 'player' ? prev.player : prev.enemy;

        const nextDuel = resolveMeleeStep(
          duel,
          dieId,
          action,
          attacker,
          defender,
          atkTeam,
          defTeam
        );
        return {
          ...prev,
          stateVersion: prev.stateVersion + 1,
          meleeModal: nextDuel,
        };
      });
    },
    []
  );

  const handleAutoFinishMelee = () => {
    sfx.playSlash();
    setGameState((prev) => {
      if (!prev || !prev.meleeModal) return prev;
      const duel = prev.meleeModal;
      const attacker = prev.operatives.find((o) => o.uid === duel.attackerId);
      const defender = prev.operatives.find((o) => o.uid === duel.defenderId);
      if (!attacker || !defender) return prev;

      const atkTeam = attacker.side === 'player' ? prev.player : prev.enemy;
      const defTeam = defender.side === 'player' ? prev.player : prev.enemy;

      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        meleeModal: autoCompleteMeleeDuel(
          duel,
          attacker,
          defender,
          atkTeam,
          defTeam
        ),
      };
    });
  };

  const handleCloseFinishedMelee = () => {
    setGameState((prev) => {
      if (!prev || !prev.meleeModal) return prev;
      const duel = prev.meleeModal;
      const attacker = prev.operatives.find((o) => o.uid === duel.attackerId);
      const defender = prev.operatives.find((o) => o.uid === duel.defenderId);
      if (!attacker || !defender) return { ...prev, meleeModal: null };

      const atkDmg = Math.max(0, attacker.hp - duel.attackerHp);
      const defDmg = Math.max(0, defender.hp - duel.defenderHp);

      let cur: GameState = {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        meleeModal: null,
        aiBanner: null,
        effects: [
          ...prev.effects,
          makeEffect({
            type: 'slash',
            x: defender.x,
            y: defender.y,
            color: '#ffd54f',
          }),
        ],
      };

      if (defDmg > 0 || duel.stunAppliedToDef) {
        cur = applyDamageToOperative(
          cur,
          defender.uid,
          defDmg,
          attacker.uid,
          Boolean(duel.stunAppliedToDef),
          {
            spentRiledInAction: Boolean(duel.defenderSpentRiled),
            isCritOrDevastatingOnly: false,
          }
        ).nextState;
      } else if (duel.defenderSpentRiled) {
        cur = applyDamageToOperative(cur, defender.uid, 0, attacker.uid, false, {
          spentRiledInAction: true,
        }).nextState;
      }
      if (atkDmg > 0 || duel.stunAppliedToAtk) {
        cur = applyDamageToOperative(
          cur,
          attacker.uid,
          atkDmg,
          defender.uid,
          Boolean(duel.stunAppliedToAtk),
          {
            spentRiledInAction: Boolean(duel.attackerSpentRiled),
            isCritOrDevastatingOnly: false,
          }
        ).nextState;
      } else if (duel.attackerSpentRiled) {
        cur = applyDamageToOperative(cur, attacker.uid, 0, defender.uid, false, {
          spentRiledInAction: true,
        }).nextState;
      }

      if (attacker.side === 'player') {
        cur = markTutorialStep(cur, 3);
      }

      // Prompt 'Ere We Go! if Engage non-Grot Nob killed enemy after Charge with remaining distance and no CR enemies
      const atkAfter = cur.operatives.find((o) => o.uid === attacker.uid);
      const defAfter = cur.operatives.find((o) => o.uid === defender.uid);
      const atkTeamAfter = attacker.side === 'player' ? cur.player : cur.enemy;
      if (
        atkAfter &&
        atkAfter.hp > 0 &&
        defAfter &&
        defAfter.hp <= 0 &&
        isNonGrotNob(atkAfter) &&
        atkAfter.order === 'engage' &&
        atkAfter.hasChargedThisTurn &&
        (atkAfter.chargeRemainingInches ?? 0) >= 0.8 &&
        !atkTeamAfter.activePloys.includes('ploy_nobz_ere_we_go') &&
        getEnemiesInControlRange(atkAfter, cur.operatives).length === 0
      ) {
        cur = {
          ...cur,
          battleLog: [
            ...cur.battleLog,
            `💨【${atkAfter.template.shortName}】击倒敌军且交战区清空！可点击「咱走着! 再冲锋」消耗 1 CP 以剩余 ${atkAfter.chargeRemainingInches}" 免费二次冲锋！`,
          ].slice(-40),
        };
      }

      return withBootcampCheck(
        resolvePostActionLifecycle(cur, attacker.uid, duel.resumeAiActorId)
      );
    });
  };

  const handleFlipNobzEngageAndRileMelee = (
    side: 'attacker' | 'defender',
    flipToEngage: boolean,
    gainRiled: boolean
  ) => {
    sfx.playStormOrBuff();
    setGameState((prev) => {
      if (!prev || !prev.meleeModal) return prev;
      const duel = prev.meleeModal;
      const targetUid = side === 'attacker' ? duel.attackerId : duel.defenderId;
      return grantOrFlipNobzRiled(prev, targetUid, {
        flipToEngage,
        grantRiled: gainRiled,
        sourceLabel: side === 'attacker' ? '抓取肉搏攻骰' : '抓取迎战骰',
      }).nextState;
    });
  };

  const handleToggleMeleeRiledEffect = (
    side: 'attacker' | 'defender',
    mode: 'strike_d3' | 'ignore_1d6'
  ) => {
    sfx.playClick();
    setGameState((prev) => {
      if (!prev || !prev.meleeModal) return prev;
      const duel = prev.meleeModal;
      if (side === 'attacker') {
        return {
          ...prev,
          meleeModal: {
            ...duel,
            attackerRiledStrikeArmed:
              mode === 'strike_d3' ? !duel.attackerRiledStrikeArmed : duel.attackerRiledStrikeArmed,
            attackerRiledIgnoreEnabled:
              mode === 'ignore_1d6' ? !duel.attackerRiledIgnoreEnabled : duel.attackerRiledIgnoreEnabled,
          },
        };
      }
      return {
        ...prev,
        meleeModal: {
          ...duel,
          defenderRiledStrikeArmed:
            mode === 'strike_d3' ? !duel.defenderRiledStrikeArmed : duel.defenderRiledStrikeArmed,
          defenderRiledIgnoreEnabled:
            mode === 'ignore_1d6' ? !duel.defenderRiledIgnoreEnabled : duel.defenderRiledIgnoreEnabled,
        },
      };
    });
  };

  const handleTriggerLuckyGrotMelee = (side: 'attacker' | 'defender') => {
    setGameState((prev) => {
      if (!prev || !prev.meleeModal) return prev;
      const duel = prev.meleeModal;
      const attacker = prev.operatives.find((o) => o.uid === duel.attackerId);
      const defender = prev.operatives.find((o) => o.uid === duel.defenderId);
      if (!attacker || !defender) return prev;
      const actingOp = side === 'attacker' ? attacker : defender;
      const isActingEnemy = actingOp.side === 'enemy';
      const actingTeam = isActingEnemy ? prev.enemy : prev.player;
      if (
        !isNobzGrot(actingOp) ||
        actingTeam.cp < 1 ||
        actingTeam.activePloys.includes('ploy_nobz_lucky_grot')
      ) {
        return prev;
      }
      const nextTeam = {
        ...actingTeam,
        cp: actingTeam.cp - 1,
        activePloys: [...actingTeam.activePloys, 'ploy_nobz_lucky_grot'],
      };
      const hitT = side === 'attacker' ? duel.atkExpectedHit : duel.defExpectedHit;
      const critT = side === 'attacker' ? duel.atkExpectedCrit : duel.defExpectedCrit;
      const nextDuel = applyLuckyGrotToMelee(duel, side, actingOp, hitT, critT);
      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        player: isActingEnemy ? prev.player : nextTeam,
        enemy: isActingEnemy ? nextTeam : prev.enemy,
        meleeModal: nextDuel,
        battleLog: [
          ...prev.battleLog,
          `🍀【${actingOp.template.shortName}】发动【走运的屁精 Lucky Grot】(-1 CP)，偷换近战骰并丢弃未命中骰！`,
        ].slice(-40),
      };
    });
  };

  const handleTriggerEreWeGo = () => {
    if (!gameState || !activeOp) return;
    pushUndoSnapshot(gameState);
    sfx.playStormOrBuff();
    setGameState((prev) => {
      if (!prev || !prev.selectedOperativeId) return prev;
      const op = prev.operatives.find((o) => o.uid === prev.selectedOperativeId);
      if (
        !op ||
        !isNonGrotNob(op) ||
        op.order !== 'engage' ||
        !op.hasChargedThisTurn ||
        (op.chargeRemainingInches ?? 0) < 0.8
      ) {
        return prev;
      }
      const isEnemy = op.side === 'enemy';
      const team = isEnemy ? prev.enemy : prev.player;
      if (team.cp < 1 || team.activePloys.includes('ploy_nobz_ere_we_go')) {
        return prev;
      }
      if (getEnemiesInControlRange(op, prev.operatives).length > 0) {
        return prev;
      }
      const nextTeam = {
        ...team,
        cp: team.cp - 1,
        activePloys: [...team.activePloys, 'ploy_nobz_ere_we_go'],
      };
      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        player: isEnemy ? prev.player : nextTeam,
        enemy: isEnemy ? nextTeam : prev.enemy,
        actionMode: 'charge',
        operatives: prev.operatives.map((o) =>
          o.uid === op.uid
            ? {
                ...o,
                ap: o.ap + 1,
                hasChargedThisTurn: false,
                chargeRemainingInches: 0,
              }
            : o
        ),
        battleLog: [
          ...prev.battleLog,
          `💨【${op.template.shortName}】发动【咱走着! 'Ere We Go!】(-1 CP)，免费开启第二次冲锋！`,
        ].slice(-40),
      };
    });
  };

  const handleActivatePloy = (ploy: PloyCard) => {
    pushUndoSnapshot(gameState);
    sfx.playStormOrBuff();
    setGameState((prev) => {
      if (!prev) return prev;
      const actingSide: TeamSide =
        (prev.mode === 'pvp' && prev.activeTurnSide === 'enemy') ||
        (prev.mode === 'online_pvp' && prev.onlineRole === 'enemy')
          ? 'enemy'
          : 'player';

      let next = activateOrTogglePloy(prev, ploy, actingSide);
      if (next === prev) return prev;

      // Refresh live combat preview modifiers if player activated a Firefight Ploy inside Shooting/Melee preview!
      if (next.shootingModal && next.shootingModal.stage === 'confirm_target') {
        const sm = next.shootingModal;
        const atk = next.operatives.find((o) => o.uid === sm.attackerId);
        const def = next.operatives.find((o) => o.uid === sm.defenderId);
        if (atk && def) {
          next = {
            ...next,
            shootingModal: createShootingPreview(
              atk,
              def,
              sm.weapon,
              sm.targeting,
              sm.apCost,
              atk.side === 'player' ? next.player : next.enemy,
              def.side === 'player' ? next.player : next.enemy,
              next.operatives,
              next.zoneTokens
            ),
          };
        }
      }
      if (next.meleeModal && next.meleeModal.stage === 'confirm_target') {
        const mm = next.meleeModal;
        const atk = next.operatives.find((o) => o.uid === mm.attackerId);
        const def = next.operatives.find((o) => o.uid === mm.defenderId);
        if (atk && def) {
          next = {
            ...next,
            meleeModal: createMeleePreview(
              atk,
              def,
              mm.attackerWeapon,
              atk.side === 'player' ? next.player : next.enemy,
              def.side === 'player' ? next.player : next.enemy,
              next.operatives,
              next.zoneTokens
            ),
          };
        }
      }

      return next;
    });
  };

  const memoMatchAdv = useMemo(
    () => (gameState ? computeMatchAdvantage(gameState) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      gameState?.stateVersion,
      gameState?.phase,
      gameState?.turningPoint,
      gameState?.operatives,
      gameState?.player.score,
      gameState?.enemy.score,
    ]
  );

  const handleInspectOperative = useCallback((uid: string) => {
    if (isSplitScreenRef.current) {
      setInspectedOpUid(uid);
      setSplitRightTab('unit');
      return;
    }
    setGameState((p) => (p ? { ...p, inspectOperativeId: uid } : p));
  }, []);

  const handleRepositionDeploymentAt = useCallback(
    (x: number, y: number, opUid?: string) => {
      const st = latestGameStateRef.current;
      if (!st) return;
      const opId = opUid ?? st.selectedOperativeId;
      if (!opId) return;
      sfx.playMove();
      setGameState((prev) =>
        prev ? repositionDeploymentOperative(prev, opId, x, y) : prev
      );
    },
    []
  );

  const handleCommitUniqueActionAt = useCallback(
    (x: number, y: number, targetUid?: string) => {
      const st = latestGameStateRef.current;
      if (!st?.selectedOperativeId || !st.selectedUniqueActionId) return;
      const opId = st.selectedOperativeId;
      pushUndoSnapshot(st);
      sfx.playStormOrBuff();
      setGameState((prev) => {
        if (!prev || !prev.selectedUniqueActionId) return prev;
        const next = markTutorialStep(
          performUniqueActionImmediate(prev, opId, prev.selectedUniqueActionId, x, y, targetUid),
          2
        );
        return withBootcampCheck(resolvePostActionLifecycle(next, opId));
      });
    },
    [pushUndoSnapshot]
  );

  const handleCommitEquipmentAt = useCallback(
    (x: number, y: number) => {
      const st = latestGameStateRef.current;
      if (!st?.selectedOperativeId) return;
      const opId = st.selectedOperativeId;
      const eqMap: Record<string, EquipmentId> = {
        throw_smoke: 'eq_smoke_grenade',
        throw_eq_frag: 'eq_frag_pack',
        place_eq_barricade: 'eq_barricade',
      };
      const eqId = eqMap[st.actionMode];
      if (!eqId) return;
      pushUndoSnapshot(st);
      sfx.playExplosion();
      setGameState((prev) => {
        if (!prev) return prev;
        const next = markTutorialStep(performEquipmentAction(prev, opId, eqId, x, y), 2);
        return withBootcampCheck(resolvePostActionLifecycle(next, opId));
      });
    },
    [pushUndoSnapshot]
  );

  const handleCommitStrategyStormAt = useCallback((x: number, y: number) => {
    const st = latestGameStateRef.current;
    if (!st) return;
    sfx.playStormOrBuff();
    const stormOwner: TeamSide =
      st.mode === 'online_pvp' && st.onlineRole === 'enemy' ? 'enemy' : 'player';
    setGameState((prev) => {
      if (!prev) return prev;
      const existing = prev.zoneTokens.find(
        (z) => z.type === 'storm' && z.owner === stormOwner
      );
      const nextZones = existing
        ? prev.zoneTokens.map((z) => (z.id === existing.id ? { ...z, x, y } : z))
        : [
            ...prev.zoneTokens,
            {
              id: `storm_${stormOwner}`,
              type: 'storm' as const,
              owner: stormOwner,
              x,
              y,
              radius: 6.0,
              label: '6" 元素风暴',
            },
          ];
      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        actionMode: 'idle',
        zoneTokens: nextZones,
        battleLog: [
          ...prev.battleLog,
          `❄️ 战略弈策：已将 6" 元素风暴部署至 (${x.toFixed(1)}", ${y.toFixed(1)}")！`,
        ],
      };
    });
  }, []);

  const handleToggleFloorViewMode = useCallback((mode: FloorViewMode) => {
    sfx.playClick();
    setGameState((p) => (p ? { ...p, floorViewMode: mode } : p));
  }, []);

  const handleChangeTargetMoveFloor = useCallback((floor: FloorLevel) => {
    sfx.playClick();
    setGameState((p) => (p ? { ...p, targetMoveFloor: floor } : p));
  }, []);

  const handleSwitchBuildingFloorInPlace = useCallback(() => {
    const st = latestGameStateRef.current;
    if (!st?.selectedOperativeId) return;
    const opId = st.selectedOperativeId;
    pushUndoSnapshot(st);
    sfx.playMove();
    setGameState((p) =>
      p
        ? withBootcampCheck(
            resolvePostActionLifecycle(switchOperativeBuildingFloor(p, opId), opId)
          )
        : p
    );
  }, [pushUndoSnapshot]);

  const sceneTransitionCurtainNode = (
    <SceneTransitionCurtain
      active={sceneCurtain.active}
      mode={sceneCurtain.mode}
      playerTeamName={sceneCurtain.playerTeamName}
      enemyTeamName={sceneCurtain.enemyTeamName}
      killzoneName={sceneCurtain.killzoneName}
      onComplete={() =>
        setSceneCurtain((prev) => (prev.active ? { ...prev, active: false } : prev))
      }
    />
  );

  if (!gameState || gameState.screen === 'setup') {
    return (
      <>
        <SetupScreen
          onStartBattleState={handleStartBattle}
          accountProfile={accountProfile}
          onAccountProfileChange={handleAccountProfileChange}
        />
        {sceneTransitionCurtainNode}
      </>
    );
  }

  const getSkinIdForSide = (side: TeamSide): string | undefined =>
    side === 'player'
      ? gameState.cosmetics?.playerSkinId
      : gameState.cosmetics?.enemySkinId;

  // ==================== BATTLE & GAMEOVER SCREEN ====================
  const activeOp =
    gameState.operatives.find((o) => o.uid === gameState.selectedOperativeId) ||
    null;

  const inspectOp = gameState.inspectOperativeId
    ? gameState.operatives.find((o) => o.uid === gameState.inspectOperativeId) ||
      null
    : null;

  const canControlActiveSide =
    gameState.mode === 'pvp'
      ? true
      : gameState.mode === 'online_pvp'
      ? gameState.onlineRole === gameState.activeTurnSide
      : gameState.activeTurnSide === 'player';

  const canActWithSelected =
    gameState.phase === 'firefight' &&
    Boolean(activeOp) &&
    canControlActiveSide &&
    activeOp!.side === gameState.activeTurnSide &&
    (!activeOp!.activatedThisTurn || Boolean(activeOp!.isCounteracting)) &&
    activeOp!.hp > 0;

  // KT3E Rule: Operative declares Conceal or Engage at the start of its activation BEFORE spending AP!
  const canChangeOrderNow =
    canActWithSelected &&
    !activeOp!.isCounteracting &&
    activeOp!.ap === activeOp!.maxAp;

  const activeActingTeam =
    gameState.activeTurnSide === 'player' ? gameState.player : gameState.enemy;
  const ignoreHeavyMoveLimitNow = activeOp
    ? canOperativeIgnoreHeavyMoveLimit(activeOp, activeActingTeam)
    : false;
  const heavyShotLockedMove = Boolean(
    activeOp && isMoveBlockedByHeavyShot(activeOp, 'move', ignoreHeavyMoveLimitNow).blocked
  );
  const heavyShotLockedDash = Boolean(
    activeOp && isMoveBlockedByHeavyShot(activeOp, 'dash', ignoreHeavyMoveLimitNow).blocked
  );
  const heavyShotLockedCharge = Boolean(
    activeOp && isMoveBlockedByHeavyShot(activeOp, 'charge', ignoreHeavyMoveLimitNow).blocked
  );

  const engagedEnemies = activeOp
    ? getEnemiesInControlRange(activeOp, gameState.operatives)
    : [];

  const rangedWeapons = activeOp
    ? activeOp.template.weapons.filter((w) => w.type === 'ranged')
    : [];

  const usableRangedWeapons = activeOp
    ? rangedWeapons.filter(
        (w) =>
          !isHeavyWeaponBlockedByMove(activeOp, w, ignoreHeavyMoveLimitNow).blocked
      )
    : [];

  const hasSilentWeapon = usableRangedWeapons.some((w) => w.rules.includes('silent'));
  const selectableRangedWeapons =
    activeOp && activeOp.order === 'conceal' && !canChangeOrderNow
      ? usableRangedWeapons.filter((w) => w.rules.includes('silent'))
      : usableRangedWeapons;

  const activeOpInStorm = activeOp
    ? isPointInStorm(activeOp.x, activeOp.y, activeOp.side, gameState.zoneTokens)
    : false;
  const anyEnemyInFriendlyStorm = activeOp
    ? gameState.operatives.some(
        (e) =>
          e.hp > 0 &&
          e.side !== activeOp.side &&
          isPointInStorm(e.x, e.y, activeOp.side, gameState.zoneTokens)
      )
    : false;
  const canConcealChargeNow =
    Boolean(activeOp?.template.concealChargeAlways) ||
    ((activeOp?.template.sprite.startsWith('sw_') ?? false) &&
      (activeOpInStorm || anyEnemyInFriendlyStorm));

  const maxShoots = activeOp
    ? getEffectiveMaxShoots(activeOp, gameState.operatives)
    : 1;
  const maxFights = activeOp ? getEffectiveMaxFights(activeOp) : 1;

  const hasZeroApActionReady = Boolean(
    canActWithSelected &&
      activeOp?.template.uniqueActions.some(
        (u) =>
          u.apCost === 0 &&
          !activeOp.usedOnceTurnActions.includes(u.id) &&
          !activeOp.usedOnceBattleActions.includes(u.id)
      )
  );

  const canMove =
    canActWithSelected &&
    activeOp!.ap >= 1 &&
    !activeOp!.hasMovedThisActivation &&
    !activeOp!.hasChargedThisTurn &&
    !isMoveBlockedByHeavyShot(activeOp!, 'move', ignoreHeavyMoveLimitNow).blocked &&
    canPerformActionInCounteract(activeOp!, 'move') &&
    engagedEnemies.length === 0;

  const canDash =
    canActWithSelected &&
    activeOp!.ap >= 1 &&
    !activeOp!.hasDashedThisActivation &&
    !activeOp!.hasChargedThisTurn &&
    !isMoveBlockedByHeavyShot(activeOp!, 'dash', ignoreHeavyMoveLimitNow).blocked &&
    canPerformActionInCounteract(activeOp!, 'dash') &&
    engagedEnemies.length === 0;

  const canShoot =
    canActWithSelected &&
    activeOp!.ap >= 1 &&
    usableRangedWeapons.length > 0 &&
    (activeOp!.order === 'engage' || hasSilentWeapon || canChangeOrderNow) &&
    activeOp!.shootCountThisActivation < maxShoots &&
    canPerformActionInCounteract(activeOp!, 'shoot') &&
    engagedEnemies.length === 0;

  const canCharge =
    canActWithSelected &&
    activeOp!.ap >= 1 &&
    !activeOp!.hasMovedThisActivation &&
    !activeOp!.hasDashedThisActivation &&
    !activeOp!.hasChargedThisTurn &&
    !isMoveBlockedByHeavyShot(activeOp!, 'charge', ignoreHeavyMoveLimitNow).blocked &&
    canPerformActionInCounteract(activeOp!, 'charge') &&
    (activeOp!.order === 'engage' || canConcealChargeNow || canChangeOrderNow) &&
    engagedEnemies.length === 0;

  const canFight =
    canActWithSelected &&
    activeOp!.ap >= 1 &&
    engagedEnemies.length > 0 &&
    canPerformActionInCounteract(activeOp!, 'fight') &&
    activeOp!.fightCountThisActivation < maxFights;

  const canFallBack =
    canActWithSelected &&
    !gameState.isCounteractWindow &&
    activeOp!.ap >= 2 &&
    engagedEnemies.length > 0 &&
    !activeOp!.hasMovedThisActivation &&
    !activeOp!.hasChargedThisTurn &&
    !isMoveBlockedByHeavyShot(activeOp!, 'fall_back', ignoreHeavyMoveLimitNow).blocked;

  const nearbyDoor = activeOp
    ? getNearbyClosedOrOpenDoor(activeOp, gameState.killzone)
    : null;

  const nearbyControllableObj = activeOp
    ? gameState.killzone.objectives.find((obj) => {
        const d =
          distPoints(activeOp.x, activeOp.y, obj.x, obj.y) -
          getBaseRadiusInches(activeOp.template.baseSize);
        if (d > 1.55) return false;
        const ctrl = getObjectiveControlInfo(
          obj,
          gameState.operatives,
          gameState.critOp.id
        );
        return ctrl.controlledBy === activeOp.side;
      })
    : undefined;

  const currentTeamForHud =
    (gameState.mode === 'pvp' && gameState.activeTurnSide === 'enemy') ||
    (gameState.mode === 'online_pvp' && gameState.onlineRole === 'enemy')
      ? gameState.enemy
      : gameState.player;

  const aliveMySquadCount = gameState.operatives.filter(
    (o) => o.side === currentTeamForHud.side && o.hp > 0
  ).length;

  const matchAdv = memoMatchAdv!;

  const canUndoNow =
    gameState.screen === 'battle' &&
    gameState.mode !== 'online_pvp' &&
    undoStack.length > 0 &&
    !(Boolean(gameState.isRankedMatch) && undosRemaining <= 0);

  const splitInspectedOp = (() => {
    const hovered = hoveredOpUid
      ? gameState.operatives.find((o) => o.uid === hoveredOpUid) ?? null
      : null;
    if (hovered) return hovered;
    const pinned = inspectedOpUid
      ? gameState.operatives.find((o) => o.uid === inspectedOpUid) ?? null
      : null;
    if (pinned) return pinned;
    if (activeOp) return activeOp;
    return (
      gameState.operatives.find(
        (o) => o.side === currentTeamForHud.side && o.hp > 0
      ) ??
      gameState.operatives[0] ??
      null
    );
  })();

  const handleRevealTacOp = (side: TeamSide = 'player') => {
    sfx.playObjectiveCapture();
    setGameState((p) => {
      if (!p) return p;
      if (side === 'enemy') {
        return {
          ...p,
          stateVersion: p.stateVersion + 1,
          enemy: { ...p.enemy, tacOpRevealed: true },
          battleLog: [
            ...p.battleLog,
            `🃏 🔴 2P 红方公开亮明机密战术暗牌：【${p.enemy.tacOp.name}】！`,
          ],
        };
      }
      return {
        ...p,
        stateVersion: p.stateVersion + 1,
        player: { ...p.player, tacOpRevealed: true },
        battleLog: [
          ...p.battleLog,
          `🃏 ${
            p.mode === 'pvp' ? '🔵 1P 蓝方' : '我方'
          }公开亮明机密战术暗牌：【${p.player.tacOp.name}】！`,
        ],
      };
    });
  };

  const handleSelectSubOption = (subId: string) => {
    sfx.playClick();
    setGameState((p) => {
      if (!p || p.phase !== 'strategy') return p;
      const isEnemySide =
        (p.mode === 'pvp' && p.activeTurnSide === 'enemy') ||
        (p.mode === 'online_pvp' && p.onlineRole === 'enemy');
      const targetSide = isEnemySide ? 'enemy' : 'player';
      if (p[targetSide].roster.id !== 'admech_clade') return p;
      return isEnemySide
        ? {
            ...p,
            stateVersion: p.stateVersion + 1,
            enemy: { ...p.enemy, selectedSubOptionId: subId },
          }
        : {
            ...p,
            stateVersion: p.stateVersion + 1,
            player: { ...p.player, selectedSubOptionId: subId },
          };
    });
  };

  const handleTriggerUniqueAction = (ua: UniqueActionDef) => {
    if (!activeOp) return;
    const usedTurn = activeOp.usedOnceTurnActions.includes(ua.id);
    const usedBattle = activeOp.usedOnceBattleActions.includes(ua.id);
    if (activeOp.ap < ua.apCost || usedTurn || usedBattle) return;
    setShowInteractTray(false);
    if (ua.effectType === 'squig_boom') {
      pushUndoSnapshot(gameState);
      sfx.playExplosion();
      setGameState((p) =>
        p
          ? withBootcampCheck(
              resolvePostActionLifecycle(
                performUniqueActionImmediate(
                  p,
                  activeOp.uid,
                  ua.id,
                  activeOp.x,
                  activeOp.y
                ),
                activeOp.uid
              )
            )
          : p
      );
    } else {
      sfx.playClick();
      setGameState((p) =>
        p
          ? {
              ...p,
              actionMode: 'unique_action',
              selectedUniqueActionId: ua.id,
            }
          : p
      );
    }
  };

  const handleTriggerEquipment = (eqId: EquipmentId) => {
    if (!activeOp) return;
    if (
      activeOp.ap < 1 ||
      currentTeamForHud.usedEquipmentIds.includes(eqId)
    ) {
      return;
    }
    setShowInteractTray(false);
    if (eqId === 'eq_med_stimms') {
      pushUndoSnapshot(gameState);
      sfx.playStormOrBuff();
      setGameState((p) =>
        p
          ? withBootcampCheck(
              resolvePostActionLifecycle(
                performEquipmentAction(
                  p,
                  activeOp.uid,
                  'eq_med_stimms',
                  activeOp.x,
                  activeOp.y
                ),
                activeOp.uid
              )
            )
          : p
      );
    } else {
      sfx.playClick();
      const modeMap: Record<string, GameState['actionMode']> = {
        eq_smoke_grenade: 'throw_smoke',
        eq_frag_pack: 'throw_eq_frag',
        eq_barricade: 'place_eq_barricade',
      };
      setGameState((p) =>
        p ? { ...p, actionMode: modeMap[eqId] || 'idle' } : p
      );
    }
  };

  const handleTriggerObjectiveMission = (objId: 'A' | 'B' | 'C') => {
    if (!activeOp || activeOp.ap < 1) return;
    pushUndoSnapshot(gameState);
    sfx.playObjectiveCapture();
    setShowInteractTray(false);
    setGameState((p) =>
      p
        ? withBootcampCheck(
            resolvePostActionLifecycle(
              performObjectiveMissionAction(p, activeOp.uid, objId),
              activeOp.uid
            )
          )
        : p
    );
  };

  const handleTriggerDoorToggle = (doorId: string) => {
    if (!activeOp || activeOp.ap < 1) return;
    pushUndoSnapshot(gameState);
    sfx.playHatchToggle();
    setShowInteractTray(false);
    setGameState((p) =>
      p
        ? withBootcampCheck(
            resolvePostActionLifecycle(
              toggleHatchwayDoor(p, activeOp.uid, doorId),
              activeOp.uid
            )
          )
        : p
    );
  };

  const handleTriggerGuard = () => {
    if (
      !activeOp ||
      activeOp.ap < 1 ||
      activeOp.onGuard ||
      (activeOp.order === 'conceal' && !canChangeOrderNow)
    ) {
      return;
    }
    pushUndoSnapshot(gameState);
    sfx.playClick();
    setShowInteractTray(false);
    setGameState((p) => (p ? enterGuardOverwatch(p, activeOp.uid) : p));
  };

  const handleTriggerFallBack = () => {
    if (!canFallBack) return;
    sfx.playClick();
    setShowInteractTray(false);
    setGameState((p) => (p ? { ...p, actionMode: 'fall_back' } : p));
  };

  const handleEndActivation = () => {
    if (!canActWithSelected || !activeOp) return;
    pushUndoSnapshot(gameState);
    sfx.playClick();
    setShowInteractTray(false);
    setShowSquadDrawer(false);
    setInspectedOpUid(null);
    setGameState((p) =>
      p
        ? withBootcampCheck(
            advanceTurnAfterActivation(p, activeOp.uid, p.isCounteractWindow)
          )
        : p
    );
  };

  const shootingDockEl = gameState.shootingModal ? (
    <OnBoardShootingDock
      embedded={isSplitScreen}
      state={gameState}
      seq={gameState.shootingModal}
      onCancelTargetPreview={handleCancelShootPreview}
      onConfirmLockTarget={handleConfirmLockShoot}
      onRollAttackDice={handleRollAttackDice}
      onRollDefenseDice={handleRollDefenseDice}
      onCommandRerollAttackDie={handleRerollAttackDie}
      onCommandRerollDefenseDie={handleRerollDefenseDie}
      onApplyFinalDamage={handleConfirmShooting}
      onToggleFastDice={() => {
        sfx.playClick();
        setGameState((p) =>
          p ? { ...p, fastDiceMode: !p.fastDiceMode } : p
        );
      }}
      onQuickActivatePloy={handleActivatePloy}
      onFlipNobzEngageAndRile={handleFlipNobzEngageAndRileShooting}
      onTriggerRiledIgnoreShooting={handleTriggerRiledIgnoreShooting}
      onTriggerLuckyGrotShooting={handleTriggerLuckyGrotShooting}
      onVisualBurst={handleShootingVisualBurst}
    />
  ) : null;

  const meleeDockEl = gameState.meleeModal ? (
    <OnBoardMeleeDock
      embedded={isSplitScreen}
      state={gameState}
      duel={gameState.meleeModal}
      onCancelMeleePreview={handleCancelMeleePreview}
      onConfirmLockMelee={handleConfirmLockMelee}
      onRollMeleeAttacker={handleRollMeleeAttacker}
      onRollMeleeDefender={handleRollMeleeDefender}
      onPlayerChooseMeleeDie={handlePlayerChooseMeleeDie}
      onAutoFinishMelee={handleAutoFinishMelee}
      onCloseFinishedMelee={handleCloseFinishedMelee}
      onToggleFastDice={() => {
        sfx.playClick();
        setGameState((p) =>
          p ? { ...p, fastDiceMode: !p.fastDiceMode } : p
        );
      }}
      onQuickActivatePloy={handleActivatePloy}
      onFlipNobzEngageAndRileMelee={handleFlipNobzEngageAndRileMelee}
      onToggleMeleeRiledEffect={handleToggleMeleeRiledEffect}
      onTriggerLuckyGrotMelee={handleTriggerLuckyGrotMelee}
      onVisualBurst={handleMeleeVisualBurst}
    />
  ) : null;

  return (
    <>
    <div
      className={`battle-app-shell${
        !isSplitScreen && (gameState.shootingModal || gameState.meleeModal)
          ? ' duel-dock-active'
          : ''
      }${isSplitScreen ? ' is-split-screen' : ''}${
        isDesktopWorkbench ? ' is-desktop-workbench' : ''
      }`}
      data-phase={gameState.phase}
    >
      <div className="battle-status-panels">
      {/* COMPACT SINGLE-ROW BATTLE HEADER (~48px in Firefight for 78%+ Playfield Screen Ratio) */}
      <header className="battle-topbar">
        <div className="topbar-row-1">
          <div className="topbar-left-group">
            <button
              type="button"
              className="topbar-icon-btn hub-back-btn"
              onClick={() => {
                sfx.playClick();
                setShowBattleMenu(false);
                setGameState(null);
              }}
              aria-label="返回对弈大厅"
              title="返回对弈大厅"
            >
              🏛️
            </button>

            <div className="hud-score-pill blue">
              <span className="hsp-dot blue" aria-hidden="true" />
              <strong className="hsp-vp" title={`蓝方 ${gameState.player.roster.name.split(' · ')[0]} 胜利点`}>
                {getTotalVp(gameState.player)}
              </strong>
              <button
                id="open-ploys-btn"
                type="button"
                className={`hsp-cp-btn blue ${
                  currentTeamForHud.activePloys.length > 0 ? 'has-ploys' : ''
                }`}
                onClick={() => {
                  sfx.playClick();
                  if (isSplitScreen) {
                    setSplitRightTab((cur) =>
                      cur === 'ploys' ? 'unit' : 'ploys'
                    );
                  } else {
                    setShowPloys(true);
                  }
                }}
                title="点击打开团策手牌（同回合可叠加多个团策）"
              >
                ⚡{gameState.player.cp}
                {gameState.player.activePloys.length > 0 && (
                  <em className="hsp-ploy-cnt">+{gameState.player.activePloys.length}</em>
                )}
              </button>
            </div>
          </div>

          <div className="topbar-center-capsule">
            <div className="topbar-turn-line">
              <button
                type="button"
                className={`topbar-turn-pill ${
                  gameState.activeTurnSide === 'player' ? 'p-turn' : 'e-turn'
                }`}
                onClick={() => {
                  sfx.playClick();
                  setShowMissionIntel(true);
                }}
                title={`${gameState.killzone.name} · ${gameState.critOp.name}（点击查看任务与暗牌）`}
              >
                <span className="turn-label-full">
                  {gameState.screen === 'gameover'
                    ? '🏁 终局'
                    : gameState.phase === 'deployment'
                    ? '📍 部署'
                    : gameState.phase === 'strategy'
                    ? `R${gameState.turningPoint}/4 · 战略`
                    : gameState.isCounteractWindow
                    ? '⚡ 反制'
                    : `R${gameState.turningPoint}/4 · ${
                        gameState.activeTurnSide === 'player'
                          ? '蓝方'
                          : gameState.mode === 'pve'
                          ? '敌AI'
                          : '红方'
                      }`}
                </span>
                <span className="turn-label-short">
                  {gameState.screen === 'gameover'
                    ? '🏁终局'
                    : gameState.phase === 'deployment'
                    ? '📍部署'
                    : gameState.phase === 'strategy'
                    ? `R${gameState.turningPoint}·战略`
                    : gameState.isCounteractWindow
                    ? '⚡反制'
                    : `R${gameState.turningPoint}·${
                        gameState.activeTurnSide === 'player'
                          ? '蓝'
                          : gameState.mode === 'pve'
                          ? 'AI'
                          : '红'
                      }`}
                </span>
              </button>

              {clockCfg.enabled &&
                clockCfg.stepSeconds > 0 &&
                gameState.phase === 'firefight' &&
                gameState.screen === 'battle' && (
                  <MatchClockPill
                    enabled={clockCfg.enabled}
                    active={clockActive}
                    stepSeconds={clockCfg.stepSeconds}
                    blitzSeconds={clockCfg.blitzSeconds}
                    activeReserveSeconds={
                      gameState.activeTurnSide === 'enemy'
                        ? gameState.enemyReserveSeconds ?? clockCfg.reserveSeconds
                        : gameState.playerReserveSeconds ?? clockCfg.reserveSeconds
                    }
                    clockTurnKey={clockTurnKey}
                    onClockTickEvent={handleClockTickEvent}
                  />
                )}
              {(() => {
                const pReserves = gameState.operatives.filter(
                  (o) => o.side === 'player' && o.hp > 0 && o.inReserve
                );
                const usedMat = gameState.player.materialisedThisTurn ?? 0;
                if (
                  gameState.phase !== 'firefight' ||
                  pReserves.length === 0 ||
                  usedMat >= 2 ||
                  gameState.activeTurnSide !== 'player'
                ) {
                  return null;
                }
                return (
                  <button
                    id="materialise-reserve-btn"
                    type="button"
                    className="topbar-reserve-chip"
                    onClick={() => {
                      sfx.playStormOrBuff();
                      setGameState((prev) =>
                        prev ? materialiseReserveOperative(prev, pReserves[0].uid) : prev
                      );
                    }}
                    title="应需降临：立即将 1 名预备队咒缚军团显现至信标！"
                  >
                    🔥显现({pReserves.length})
                  </button>
                );
              })()}
            </div>

            <div className="topbar-obj-dots">
              {gameState.killzone.objectives.map((obj) => {
                const info = getObjectiveControlInfo(
                  obj,
                  gameState.operatives,
                  gameState.critOp.id
                );
                return (
                  <span
                    key={obj.id}
                    className={`obj-mini-dot ${
                      info.controlledBy ? `ctrl-${info.controlledBy}` : ''
                    }`}
                    title={`目标点 ${obj.id}：蓝${info.playerApl} / 红${info.enemyApl}`}
                  >
                    {obj.id}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="topbar-right-btns">
            <div className="hud-score-pill red">
              <span
                className="hsp-cp-read enemy"
                title={`红方 ${gameState.enemy.roster.name.split(' · ')[0]} 指挥点`}
              >
                ⚡{gameState.enemy.cp}
                {gameState.enemy.activePloys.length > 0 && (
                  <em className="hsp-ploy-cnt">+{gameState.enemy.activePloys.length}</em>
                )}
              </span>
              <strong className="hsp-vp">{getTotalVp(gameState.enemy)}</strong>
              <span className="hsp-dot red" aria-hidden="true" />
            </div>

            <button
              id="topbar-piece-style-btn"
              type="button"
              className={`topbar-piece-style-pill${
                pieceStyle === 'chibi' ? ' is-chibi' : ''
              }`}
              onClick={handleTogglePieceStyle}
              title={
                pieceStyle === 'token'
                  ? '当前：俯视战术圆盘指示物（点击切换为 Q版立绘）'
                  : '当前：Q版特工立绘（点击切换为俯视战术圆盘指示物）'
              }
              aria-label="切换棋子表现风格"
            >
              <span className={pieceStyle === 'token' ? 'is-active' : ''}>
                圆盘
              </span>
              <span className="tps-sep">/</span>
              <span className={pieceStyle === 'chibi' ? 'is-active' : ''}>
                立绘
              </span>
            </button>

            <button
              id="battle-theme-toggle-btn"
              type="button"
              className="topbar-theme-pill"
              onClick={() =>
                handleSelectUiTheme(uiTheme === 'arcade' ? 'glass' : 'arcade')
              }
              title={
                uiTheme === 'arcade'
                  ? '当前：方案A 明快手游风（点击切换 方案B 极简暗夜毛玻璃）'
                  : '当前：方案B 极简暗夜毛玻璃（点击切换 方案A 明快手游风）'
              }
            >
              {uiTheme === 'arcade' ? '☀️A' : '🌙B'}
            </button>

            <button
              id="chess-undo-btn"
              type="button"
              className="topbar-icon-btn"
              disabled={!canUndoNow}
              onClick={handleUndoMove}
              aria-label="悔棋"
              title={
                gameState.mode === 'online_pvp'
                  ? '联机房间约战不可悔棋'
                  : gameState.isRankedMatch
                  ? `悔棋（剩余 ${undosRemaining} 次）`
                  : '撤回上一手落子'
              }
            >
              ↩️
            </button>

            <button
              id="battle-menu-toggle-btn"
              type="button"
              className={`topbar-icon-btn menu-btn ${showBattleMenu ? 'active' : ''}`}
              onClick={() => {
                sfx.playClick();
                setSoundMuted(sfx.muted);
                setBgmMuted(sfx.bgmMuted);
                setShowBattleMenu((v) => !v);
              }}
              aria-label="战术菜单"
              aria-expanded={showBattleMenu}
              title="打开战术菜单（胜率/团策/装备/喊话/设置/认输）"
            >
              {showBattleMenu ? '✕' : '☰'}
            </button>
          </div>
        </div>
      </header>

      {/* ENDGAME PUZZLE GOAL & HINT BANNER */}
      {gameState.puzzleMeta && gameState.screen === 'battle' && (
        <div className="puzzle-goal-banner">
          <div className="pzb-main-row">
            <div className="pzb-goal-text">
              <span className="pzb-badge">🧩 残局</span>
              <strong>{gameState.puzzleMeta.goalDesc}</strong>
            </div>
            <div className="strat-btns-right">
              <button
                id="puzzle-hint-btn"
                type="button"
                className={`cream-rivet-btn subtle puzzle-hint-toggle-btn ${
                  showPuzzleHint ? 'is-open' : ''
                }`}
                aria-expanded={showPuzzleHint}
                onClick={() => {
                  sfx.playClick();
                  setShowPuzzleHint((v) => !v);
                }}
              >
                💡 {showPuzzleHint ? '收起' : '锦囊'}
              </button>
              <button
                id="puzzle-retry-top-btn"
                type="button"
                className="ploy-cast-btn"
                onClick={() => {
                  sfx.playStormOrBuff();
                  const def = ENDGAME_PUZZLES.find(
                    (x) => x.meta.id === gameState.puzzleMeta?.id
                  );
                  if (def) {
                    const fresh = def.buildState();
                    handleStartBattle({
                      ...fresh,
                      clockConfig: {
                        enabled: false,
                        stepSeconds: 0,
                        reserveSeconds: 0,
                        blitzSeconds: 10,
                      },
                      turnClockSeconds: 0,
                    });
                  }
                }}
              >
                ↺ 重摆
              </button>
            </div>
          </div>
          {showPuzzleHint && (
            <div className="pzb-hint-drawer">{gameState.puzzleMeta.hintText}</div>
          )}
        </div>
      )}

      {/* MINIMIZED GAME OVER STICKY BANNER WHEN INSPECTING FINAL BOARD */}
      {gameState.screen === 'gameover' && minimizeGameOverModal && (
        <div className="gameover-top-banner">
          <span>
            🏁 <strong>终局：</strong>
            {gameState.gameOverSummary}
          </span>
          <div className="strat-btns-right">
            <button
              type="button"
              className="ploy-cast-btn"
              onClick={() => setMinimizeGameOverModal(false)}
            >
              📊 战报
            </button>
            <button
              type="button"
              className="cream-rivet-btn"
              onClick={() => setGameState(null)}
            >
              🏛️ 大厅
            </button>
          </div>
        </div>
      )}

      {/* OPENING DEPLOYMENT PHASE CONTROL STRIP (Compact) */}
      {gameState.phase === 'deployment' && gameState.screen === 'battle' && (
        <div className="deployment-phase-bar">
          <div className="strat-info-left">
            <strong>
              📍 开局部署（
              {(gameState.deployingSide ?? 'player') === 'player'
                ? '蓝方 4" 区'
                : '红方 4" 区'}
              ）
            </strong>
          </div>

          <div className="strat-btns-right">
            <button
              id="deploy-all-conceal-btn"
              type="button"
              className="cream-rivet-btn subtle"
              onClick={() => {
                sfx.playClick();
                setGameState((p) =>
                  p
                    ? setTeamDeploymentOrder(
                        p,
                        p.deployingSide ?? 'player',
                        'conceal'
                      )
                    : p
                );
              }}
            >
              ▼全隐蔽
            </button>

            <button
              id="deploy-all-engage-btn"
              type="button"
              className="cream-rivet-btn subtle"
              onClick={() => {
                sfx.playClick();
                setGameState((p) =>
                  p
                    ? setTeamDeploymentOrder(
                        p,
                        p.deployingSide ?? 'player',
                        'engage'
                      )
                    : p
                );
              }}
            >
              ▲全交战
            </button>

            <button
              id="cycle-formation-btn"
              type="button"
              className="cream-rivet-btn"
              onClick={() => {
                sfx.playMove();
                setGameState((p) =>
                  p
                    ? cycleDeploymentFormation(p, p.deployingSide ?? 'player')
                    : p
                );
              }}
            >
              🔄阵型
            </button>

            <button
              id="confirm-deployment-btn"
              type="button"
              className="ploy-cast-btn start-firefight-btn"
              onClick={() => {
                sfx.playStormOrBuff();
                setGameState((p) => (p ? confirmDeploymentPhase(p) : p));
              }}
            >
              ✅{' '}
              {gameState.mode === 'pvp' &&
              (gameState.deployingSide ?? 'player') === 'player'
                ? '蓝方完毕 → 红方'
                : '确认开战 ▸'}
            </button>
          </div>
        </div>
      )}

      {/* STRATEGY PHASE ACTION STRIP (Compact TP 1..4) */}
      {gameState.phase === 'strategy' && gameState.screen === 'battle' && (
        <div className="strategy-phase-bar">
          <div className="strat-info-left">
            <strong>
              🏴 R{gameState.turningPoint} 战略
              {gameState.strategyInfo.decided
                ? ` · ${
                    gameState.initiativeSide === 'player' ? '蓝先手' : '红先手'
                  } · ⚡${currentTeamForHud.cp}CP`
                : ' · 投先攻骰...'}
            </strong>
          </div>

          <div className="strat-btns-right">
            {gameState.strategyInfo.decided &&
              currentTeamForHud.roster.ploys
                .filter((p) => p.type === 'strategy')
                .map((sp) => {
                  const isOn = currentTeamForHud.activePloys.includes(sp.id);
                  const canClick = isOn || currentTeamForHud.cp >= sp.cpCost;
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      className={`strat-inline-ploy-chip ${isOn ? 'active' : ''}`}
                      disabled={!canClick}
                      title={`${sp.description}（点击开关切换）`}
                      onClick={() => handleActivatePloy(sp)}
                    >
                      {isOn ? `✅ ${sp.name}` : `+${sp.name}(${sp.cpCost})`}
                    </button>
                  );
                })}

            {currentTeamForHud.roster.id === 'sw_wolf_scouts' && (
              <button
                id="strat-place-storm-btn"
                type="button"
                className={`subtray-btn skill ${
                  gameState.actionMode === 'strategy_place_storm' ? 'active' : ''
                }`}
                onClick={() => {
                  sfx.playStormOrBuff();
                  setGameState((p) =>
                    p
                      ? {
                          ...p,
                          actionMode:
                            p.actionMode === 'strategy_place_storm'
                              ? 'idle'
                              : 'strategy_place_storm',
                        }
                      : p
                  );
                }}
              >
                ❄️{gameState.actionMode === 'strategy_place_storm' ? '点图落风暴' : '风暴'}
              </button>
            )}

            <button
              id="commit-strategy-btn"
              type="button"
              className="ploy-cast-btn start-firefight-btn"
              onClick={() => {
                sfx.playStormOrBuff();
                setGameState((p) =>
                  p ? commitStrategyPhaseToFirefight(p) : p
                );
              }}
            >
              ⚔️ 开火 ▸
            </button>
          </div>
        </div>
      )}

      {/* COUNTERACT WINDOW BANNER (Compact 1-line) */}
      {gameState.phase === 'firefight' &&
        gameState.isCounteractWindow &&
        canControlActiveSide && (
          <div className="counteract-banner">
            <span>
              ⚡ <strong>反制窗口：</strong>选 1 名特工免费 1AP 行动
            </span>
            <button
              id="pass-counteract-btn"
              type="button"
              className="cream-rivet-btn"
              onClick={() =>
                setGameState((p) => (p ? passCounteractWindow(p) : p))
              }
            >
              ⏭️ 跳过
            </button>
          </div>
        )}

      </div>

      {/* MAIN WORKSPACE: Portrait (<=639px) | Foldable 2-Column (640..1079px) | Desktop 3-Column Workbench (>=1080px) */}
      <div
        className={`battle-main-grid${isSplitScreen ? ' is-split-screen' : ''}${
          isDesktopWorkbench ? ' is-desktop-workbench' : ''
        }`}
      >
        {/* DESKTOP 3-COLUMN LEFT TACTICAL INTEL & SQUAD STATUS PANE (>= 1080px) */}
        {isDesktopWorkbench && (
          <TacticalSplitLeftPane
            state={gameState}
            currentTeam={currentTeamForHud}
            selectedOperativeId={gameState.selectedOperativeId}
            inspectedOperativeId={splitInspectedOp?.uid ?? null}
            onSelectOperativeRow={handleSelectOperative}
            onRevealTacOp={handleRevealTacOp}
            onOpenMissionIntel={() => {
              sfx.playClick();
              setShowMissionIntel(true);
            }}
          />
        )}

        {/* CENTER BATTLEFIELD CANVAS + FLOATING TRANSIENT TOASTS (0px layout height) */}
        <main className="battle-center-stage">
          {gameState.chatBubble && (
            <div
              className={`floating-chat-bubble ${
                gameState.chatBubble.side === 'player' ? 'blue' : 'red'
              }`}
            >
              <strong>💬 {gameState.chatBubble.speakerName}：</strong>
              <span>「{gameState.chatBubble.text}」</span>
            </div>
          )}

          {gameState.aiBanner &&
            !gameState.chatBubble &&
            gameState.phase === 'firefight' && (
              <div className="ai-action-toast">{gameState.aiBanner}</div>
            )}

          <BattlefieldCanvas
            state={gameState}
            canControlActiveSide={canControlActiveSide}
            combatBurstSignal={combatBurstSignal}
            pieceStyle={pieceStyle}
            onTogglePieceStyle={handleTogglePieceStyle}
            onHoverOperativeChange={setHoveredOpUid}
            onSelectOperative={handleSelectOperative}
            onInspectOperative={handleInspectOperative}
            onCommitMove={handleCommitMove}
            onDirectCommitSpatialMove={handleDirectCommitSpatialMove}
            onDirectShootEnemy={handleDirectShootEnemy}
            onDirectChargeEnemy={handleDirectChargeEnemy}
            onSelectShootTarget={handleSelectShootTarget}
            onSelectFightTarget={handleSelectFightTarget}
            onRepositionDeploymentAt={handleRepositionDeploymentAt}
            onCommitUniqueActionAt={handleCommitUniqueActionAt}
            onCommitEquipmentAt={handleCommitEquipmentAt}
            onCommitStrategyStormAt={handleCommitStrategyStormAt}
            onToggleFloorViewMode={handleToggleFloorViewMode}
            onChangeTargetMoveFloor={handleChangeTargetMoveFloor}
            onSwitchBuildingFloorInPlace={handleSwitchBuildingFloorInPlace}
          />
        </main>

        {/* FOLDABLE (>= 640px) & DESKTOP (>= 1080px) RIGHT TACTICAL SPLIT-PANE */}
        {isSplitScreen && (
          <TacticalSplitRightPane
            state={gameState}
            currentTeam={currentTeamForHud}
            activeOp={activeOp}
            inspectedOp={splitInspectedOp}
            hoveredOpUid={hoveredOpUid}
            pinnedInspectedOpUid={inspectedOpUid}
            isDesktopWorkbench={isDesktopWorkbench}
            canControlActiveSide={canControlActiveSide}
            canActWithSelected={canActWithSelected}
            canChangeOrderNow={canChangeOrderNow}
            canConcealChargeNow={canConcealChargeNow}
            canFallBack={canFallBack}
            canUndo={canUndoNow}
            undosRemaining={undosRemaining}
            engagedEnemies={engagedEnemies}
            usableRangedWeapons={usableRangedWeapons}
            selectableRangedWeapons={selectableRangedWeapons}
            nearbyControllableObj={nearbyControllableObj}
            nearbyDoor={nearbyDoor}
            duelConsoleNode={shootingDockEl ?? meleeDockEl}
            activeTab={splitRightTab}
            onChangeTab={(tab) => {
              sfx.playClick();
              setSplitRightTab(tab);
            }}
            onClearPinnedInspect={() => {
              sfx.playClick();
              setInspectedOpUid(null);
            }}
            onSelectOperativeRow={handleSelectOperative}
            onRevealTacOp={handleRevealTacOp}
            onOpenMissionIntel={() => {
              sfx.playClick();
              setShowMissionIntel(true);
            }}
            onOpenWargearGuide={() => {
              sfx.playClick();
              setShowWargearGuide(true);
            }}
            onDeclareOrder={handleDeclareOrder}
            onToggleOrder={handleToggleOrder}
            onSelectWeaponId={(weaponId) => {
              sfx.playClick();
              setGameState((p) =>
                p ? { ...p, selectedWeaponId: weaponId } : p
              );
            }}
            onCancelAimMode={() => {
              sfx.playClick();
              setGameState((p) =>
                p
                  ? {
                      ...p,
                      actionMode: 'idle',
                      selectedUniqueActionId: null,
                    }
                  : p
              );
            }}
            onTriggerUniqueAction={handleTriggerUniqueAction}
            onTriggerEquipment={handleTriggerEquipment}
            onTriggerObjectiveMission={handleTriggerObjectiveMission}
            onTriggerDoorToggle={handleTriggerDoorToggle}
            onTriggerGuard={handleTriggerGuard}
            onTriggerFallBack={handleTriggerFallBack}
            onTriggerEreWeGo={handleTriggerEreWeGo}
            onPassCounteract={() => {
              sfx.playClick();
              setGameState((p) => (p ? passCounteractWindow(p) : p));
            }}
            onDeployAllOrder={(order) => {
              sfx.playClick();
              setGameState((p) =>
                p
                  ? setTeamDeploymentOrder(
                      p,
                      p.deployingSide ?? 'player',
                      order
                    )
                  : p
              );
            }}
            onCycleFormation={() => {
              sfx.playMove();
              setGameState((p) =>
                p
                  ? cycleDeploymentFormation(p, p.deployingSide ?? 'player')
                  : p
              );
            }}
            onConfirmDeployment={() => {
              sfx.playStormOrBuff();
              setGameState((p) => (p ? confirmDeploymentPhase(p) : p));
            }}
            onActivatePloy={handleActivatePloy}
            onSelectSubOption={handleSelectSubOption}
            onToggleStrategyStorm={() => {
              sfx.playStormOrBuff();
              setGameState((p) =>
                p
                  ? {
                      ...p,
                      actionMode:
                        p.actionMode === 'strategy_place_storm'
                          ? 'idle'
                          : 'strategy_place_storm',
                    }
                  : p
              );
            }}
            onCommitStrategyToFirefight={() => {
              sfx.playStormOrBuff();
              setGameState((p) =>
                p ? commitStrategyPhaseToFirefight(p) : p
              );
            }}
            onUndoMove={handleUndoMove}
            onEndActivation={handleEndActivation}
          />
        )}
      </div>

      <div className="battle-action-panels">
      {/* CONTEXTUAL WEAPON / WARGEAR AIMING / INTERACT SUB-TRAY */}
      {activeOp &&
        gameState.phase === 'firefight' &&
        gameState.actionMode === 'shoot' &&
        selectableRangedWeapons.length > 0 && (
          <div className="contextual-subtray">
            <span className="subtray-label">
              选择射击武器（点击地图绿圈敌军开火）：
            </span>
            <div className="subtray-pills">
              {selectableRangedWeapons.map((w) => {
                const chosen =
                  (gameState.selectedWeaponId ||
                    selectableRangedWeapons[0].id) === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    className={`subtray-btn ${chosen ? 'active' : ''}`}
                    onClick={() =>
                      setGameState((p) =>
                        p ? { ...p, selectedWeaponId: w.id } : p
                      )
                    }
                  >
                    🔫 {w.name} ({w.attacks}骰 {w.hit}+ 伤{w.dmgNormal}/
                    {w.dmgCrit}
                    {w.rules.includes('silent') ? ' · 🔇静默' : ''})
                  </button>
                );
              })}
            </div>
          </div>
        )}

      {/* ACTIVE WARGEAR / SPECIALIST SKILL / DASH AIMING BANNER */}
      {activeOp &&
        gameState.phase === 'firefight' &&
        (gameState.actionMode === 'unique_action' ||
          gameState.actionMode === 'throw_smoke' ||
          gameState.actionMode === 'throw_eq_frag' ||
          gameState.actionMode === 'place_eq_barricade' ||
          gameState.actionMode === 'dash' ||
          gameState.actionMode === 'fall_back') &&
        (() => {
          let title = '';
          let tag = '';
          let desc = '';
          if (gameState.actionMode === 'throw_smoke') {
            const m = getEquipmentRichMeta('eq_smoke_grenade');
            title = `${m.card.icon} ${m.card.name}`;
            tag = '小队共享通用装备 · 1AP';
            desc = m.aimPrompt || m.card.summary;
          } else if (gameState.actionMode === 'throw_eq_frag') {
            const m = getEquipmentRichMeta('eq_frag_pack');
            title = `${m.card.icon} ${m.card.name}`;
            tag = '小队共享通用装备 · 1AP';
            desc = m.aimPrompt || m.card.summary;
          } else if (gameState.actionMode === 'place_eq_barricade') {
            const m = getEquipmentRichMeta('eq_barricade');
            title = `${m.card.icon} ${m.card.name}`;
            tag = '小队共享通用装备 · 1AP';
            desc = m.aimPrompt || m.card.summary;
          } else if (
            gameState.actionMode === 'unique_action' &&
            gameState.selectedUniqueActionId
          ) {
            const ua = activeOp.template.uniqueActions.find(
              (u) => u.id === gameState.selectedUniqueActionId
            );
            if (ua) {
              const um = getUniqueActionRichMeta(ua);
              title = `${um.icon} ${ua.name}`;
              tag = `${activeOp.template.shortName}专属特技 · ${ua.apCost}AP · ${um.limitLabel}`;
              desc = um.aimPrompt;
            }
          } else if (gameState.actionMode === 'dash') {
            title = '💨 冲刺微调 (Dash)';
            tag = '通用机动动作 · 1AP';
            desc =
              '点击角色周围 3" 绿圈内任意合法位置快速转移落点（不可进入敌军 1" 近战控制圈）。';
          } else if (gameState.actionMode === 'fall_back') {
            title = '🏃 战术撤退 (Fall Back)';
            tag = '脱离近战动作 · 2AP';
            desc =
              '点击圆环内脱离所有敌军 1" 红圈的安全位置撤出肉搏，使友军可以自由集火该敌军！';
          }
          return (
            <div className="contextual-subtray wargear-aiming-bar">
              <div className="wargear-aim-info">
                <div className="wargear-aim-head">
                  <strong>🎯 正在释放：{title}</strong>
                  <span className="wargear-aim-tag">{tag}</span>
                </div>
                <div className="wargear-aim-desc">{desc}</div>
              </div>
              <button
                id="cancel-wargear-aim-btn"
                type="button"
                className="cream-rivet-btn subtle"
                onClick={() =>
                  setGameState((p) =>
                    p
                      ? {
                          ...p,
                          actionMode: 'idle',
                          selectedUniqueActionId: null,
                        }
                      : p
                  )
                }
              >
                ✕ 取消
              </button>
            </div>
          );
        })()}

      {/* 'ERE WE GO! FOLLOW-UP CHARGE BANNER (Official Nobz Mob Firefight Ploy) */}
      {activeOp &&
        gameState.phase === 'firefight' &&
        canControlActiveSide &&
        isNonGrotNob(activeOp) &&
        activeOp.order === 'engage' &&
        activeOp.hasChargedThisTurn &&
        (activeOp.chargeRemainingInches ?? 0) >= 0.8 &&
        engagedEnemies.length === 0 &&
        !(
          activeOp.side === 'player' ? gameState.player : gameState.enemy
        ).activePloys.includes('ploy_nobz_ere_we_go') &&
        (activeOp.side === 'player' ? gameState.player : gameState.enemy).cp >= 1 && (
          <div className="contextual-subtray" style={{ background: '#451a14', borderColor: '#f59e0b' }}>
            <span className="subtray-label" style={{ color: '#fde68a' }}>
              💨「咱走着! 'Ere We Go!」可发动（1 CP）：【{activeOp.template.shortName}】击倒敌军且交战区清空，可用剩余 {activeOp.chargeRemainingInches}" 免费二次冲锋！
            </span>
            <button
              id="trigger-ere-we-go-btn"
              type="button"
              className="combat-ploy-cast-chip"
              onClick={handleTriggerEreWeGo}
            >
              💨 发动「咱走着!」(1 CP) 再冲锋！
            </button>
          </div>
        )}

      {/* BOTTOM TACTICAL COMMAND DECK */}
      <footer className="battle-bottom-deck">
        <div className="selected-unit-bar">
          <button
            type="button"
            className="cream-rivet-btn squad-btn"
            onClick={() => {
              sfx.playClick();
              setShowInteractTray(false);
              setShowSquadDrawer((v) => !v);
            }}
            title="展开或收起小队成员名单"
          >
            👥{aliveMySquadCount}
          </button>

          {activeOp ? (
            <>
              <button
                id="inspect-selected-unit-btn"
                type="button"
                className="unit-avatar-inspect-btn"
                onClick={() =>
                  setGameState((p) =>
                    p ? { ...p, inspectOperativeId: activeOp.uid } : p
                  )
                }
              >
                <img
                  src={getOperativeDataUrl(
                    activeOp.template,
                    true,
                    getSkinIdForSide(activeOp.side)
                  )}
                  alt={activeOp.template.shortName}
                  className="kt-pixel-img hud-avatar-img"
                />
                <div className="hud-unit-names">
                  <div className="hud-unit-title">
                    {activeOp.template.shortName}{' '}
                    <span className="info-hint">ⓘ</span>
                  </div>
                  <div className="hud-unit-sub">
                    移{activeOp.template.move}" · 甲{activeOp.template.save}+
                  </div>
                </div>
              </button>

              <div className="hud-hp-ap-block">
                <div className="hud-hp-pill">
                  ❤️{activeOp.hp}/{activeOp.maxHp}
                  {(activeOp.riledTokens ?? 0) > 0 && (
                    <span className="hud-riled-tag">😡</span>
                  )}
                </div>
                <div
                  className={`hud-ap-row hud-ap-pill${activeOp.ap <= 0 ? ' is-empty' : ''}`}
                  title={`行动点 APL ${activeOp.ap}/${activeOp.maxAp}`}
                >
                  <span className="hud-ap-label">AP</span>
                  <span className="hud-ap-num">{activeOp.ap}/{activeOp.maxAp}</span>
                  <span className="hud-ap-dots">
                    {Array.from({ length: activeOp.maxAp }).map((_, i) => (
                      <i
                        key={i}
                        className={`ap-dot ${i < activeOp.ap ? 'on' : ''}`}
                      />
                    ))}
                  </span>
                </div>
                {(() => {
                  const opFloor = getOperativeFloor(activeOp, gameState.killzone);
                  const fullTerrain = describeUnderfootSpot(
                    activeOp.x,
                    activeOp.y,
                    opFloor,
                    activeOp.template.baseSize,
                    gameState.killzone
                  );
                  const coverTag = fullTerrain.includes('重掩体')
                    ? '🧱重'
                    : fullTerrain.includes('轻掩体')
                    ? '🛡️轻'
                    : '';
                  const chipLabel =
                    opFloor === 2
                      ? coverTag
                        ? `▲2F·${coverTag}`
                        : '▲2F'
                      : coverTag;
                  if (!chipLabel) return null;
                  return (
                    <span
                      className={`hud-terrain-chip ${opFloor === 2 ? 'is-f2' : ''}`}
                      title={fullTerrain}
                    >
                      {chipLabel}
                    </span>
                  );
                })()}
              </div>

              <div className="hud-unit-right-actions">
                {gameState.phase === 'firefight' &&
                canChangeOrderNow &&
                !activeOp.orderDeclaredThisActivation ? (
                  <div
                    id="activation-order-declare-bar"
                    className="order-declare-bar inline-stance-pill"
                    role="group"
                    aria-label={`姿态声明：${activeOp.template.shortName}`}
                  >
                    <button
                      id="declare-conceal-btn"
                      type="button"
                      className={`declare-order-btn conceal ${
                        activeOp.order === 'conceal' ? 'active' : ''
                      }`}
                      onClick={() => handleDeclareOrder(activeOp.uid, 'conceal')}
                      title={`贴掩体免疫平地远程射击${
                        canConcealChargeNow ? ' · 可隐蔽冲锋' : ''
                      }`}
                    >
                      <span className="dob-main">▼隐蔽</span>
                    </button>

                    <button
                      id="declare-engage-btn"
                      type="button"
                      className={`declare-order-btn engage ${
                        activeOp.order === 'engage' ? 'active' : ''
                      }`}
                      onClick={() => handleDeclareOrder(activeOp.uid, 'engage')}
                      title="解锁全部远程枪械开火与常规冲锋肉搏"
                    >
                      <span className="dob-main">▲交战</span>
                    </button>
                  </div>
                ) : (
                  <button
                    id="toggle-order-btn"
                    type="button"
                    className={`cream-rivet-btn order-switch-btn ${
                      activeOp.order === 'engage' ? 'eng' : 'con'
                    }`}
                    disabled={
                      gameState.phase === 'deployment'
                        ? activeOp.side !== (gameState.deployingSide ?? 'player') ||
                          !canControlActiveSide
                        : !canChangeOrderNow
                    }
                    onClick={handleToggleOrder}
                    title={
                      gameState.phase === 'deployment' || canChangeOrderNow
                        ? '点击声明该特工处于【▼隐蔽】或【▲交战】状态'
                        : '桌面规则：已消耗行动点，本轮激活内姿态已锁定'
                    }
                  >
                    {gameState.phase === 'firefight' &&
                    canActWithSelected &&
                    !canChangeOrderNow
                      ? '🔒'
                      : ''}
                    {activeOp.order === 'engage' ? '▲交战' : '▼隐蔽'}
                  </button>
                )}

                <button
                  type="button"
                  className={`cream-rivet-btn unit-ploy-shortcut-btn ${
                    currentTeamForHud.activePloys.length > 0 ? 'has-ploys' : ''
                  }`}
                  onClick={() => {
                    sfx.playClick();
                    setShowPloys(true);
                  }}
                  title="快速打开阵营团策手牌"
                  aria-label="打开阵营团策手牌"
                >
                  <span className="ploy-btn-icon" aria-hidden="true">🏴</span>
                  <span className="ploy-btn-label">团策</span>
                </button>
              </div>
            </>
          ) : (
            <div className="no-unit-prompt">
              {gameState.phase === 'deployment'
                ? '点击本方特工在 4" 区摆位'
                : gameState.phase === 'strategy'
                ? '点击上方【⚔️ 开火】进入交火'
                : '点击未激活的我方特工'}
            </div>
          )}
        </div>

        <div className="command-6-grid">
          <button
            id="cmd-move-btn"
            type="button"
            className={`cmd-card-btn yellow ${
              gameState.actionMode === 'move' ? 'selected-cmd' : ''
            }`}
            disabled={!canMove}
            title={
              canMove
                ? '常规自由移动（1AP）'
                : !canActWithSelected
                ? '请等待轮到你激活且选择可行动特工'
                : engagedEnemies.length > 0
                ? '当前与敌军处于 1" 肉搏交战中，无法常规移动（可点⚙️交互选择战术撤退）'
                : activeOp?.hasMovedThisActivation
                ? '本轮激活已执行过常规移动'
                : activeOp?.hasChargedThisTurn
                ? '本轮已执行过冲锋，不能再常规移动'
                : heavyShotLockedMove
                ? '已使用重武器（Heavy）开火，本轮不可移动'
                : 'AP 不足 1 点'
            }
            onClick={() => {
              sfx.playClick();
              setShowInteractTray(false);
              setGameState((p) =>
                p
                  ? {
                      ...p,
                      actionMode: p.actionMode === 'move' ? 'idle' : 'move',
                    }
                  : p
              );
            }}
          >
            <span className="cmd-icon">🥾</span>
            <span className="cmd-title">移动</span>
            <span className="cmd-sub">
              {activeOp?.isCounteracting
                ? '反制 2" · 1点'
                : activeOp
                ? `${activeOp.template.move}" 自由 · 1点`
                : '1点'}
            </span>
          </button>

          <button
            id="cmd-dash-btn"
            type="button"
            className={`cmd-card-btn yellow ${
              gameState.actionMode === 'dash' ? 'selected-cmd' : ''
            }`}
            disabled={!canDash}
            title={
              canDash
                ? `冲刺微调（${gameState.isCounteractWindow ? '2"' : '3"'} · 1AP，重武器手微调后仍可开火）`
                : !canActWithSelected
                ? '请等待轮到你激活且选择可行动特工'
                : engagedEnemies.length > 0
                ? '处于敌军 1" 交战区内，无法冲刺'
                : activeOp?.hasDashedThisActivation
                ? '本轮激活已执行过冲刺'
                : activeOp?.hasChargedThisTurn
                ? '本轮已执行过冲锋，不能再冲刺'
                : heavyShotLockedDash
                ? '已使用重武器（Heavy）开火，本轮不可冲刺'
                : 'AP 不足 1 点'
            }
            onClick={() => {
              sfx.playClick();
              setShowInteractTray(false);
              setGameState((p) =>
                p
                  ? {
                      ...p,
                      actionMode: p.actionMode === 'dash' ? 'idle' : 'dash',
                    }
                  : p
              );
            }}
          >
            <span className="cmd-icon">💨</span>
            <span className="cmd-title">冲刺</span>
            <span className="cmd-sub">
              {gameState.isCounteractWindow ? '2"微调 · 1点' : '3"微调 · 1点'}
            </span>
          </button>

          <button
            id="cmd-shoot-btn"
            type="button"
            className={`cmd-card-btn cyan ${
              gameState.actionMode === 'shoot' ? 'selected-cmd' : ''
            }`}
            disabled={!canShoot}
            title={
              canShoot
                ? '选择远程目标开火（1AP）'
                : !canActWithSelected
                ? '请等待轮到你激活且选择可行动特工'
                : engagedEnemies.length > 0
                ? '处于敌军 1" 交战区内，无法远程射击'
                : usableRangedWeapons.length === 0
                ? '无可使用的远程武器（重武器手常规移动后本轮不可开火，请改用💨冲刺）'
                : activeOp?.order === 'conceal' && !hasSilentWeapon && !canChangeOrderNow
                ? '已消耗 AP 且处于▼隐蔽状态（无静默武器），无法远程开火'
                : activeOp && activeOp.shootCountThisActivation >= maxShoots
                ? '本轮激活射击次数已达上限'
                : 'AP 不足 1 点'
            }
            onClick={() => {
              sfx.playClick();
              setShowInteractTray(false);
              setGameState((p) => {
                if (!p || !activeOp) return p;
                const silentWep = activeOp.template.weapons.find(
                  (w) => w.type === 'ranged' && w.rules.includes('silent')
                );
                const anyRanged = activeOp.template.weapons.find(
                  (w) => w.type === 'ranged'
                );
                // If already spent AP in Conceal, only Silent weapon may fire; if at start of activation without Silent, declare Engage!
                const chosenWep =
                  activeOp.order === 'conceal' && (silentWep || !canChangeOrderNow)
                    ? silentWep
                    : anyRanged;
                if (!chosenWep) return p;

                const autoDeclareEngage =
                  canChangeOrderNow &&
                  activeOp.order === 'conceal' &&
                  !chosenWep.rules.includes('silent');

                return {
                  ...p,
                  actionMode: p.actionMode === 'shoot' ? 'idle' : 'shoot',
                  selectedWeaponId: chosenWep.id,
                  operatives: autoDeclareEngage
                    ? p.operatives.map((o) =>
                        o.uid === activeOp.uid
                          ? {
                              ...o,
                              order: 'engage',
                              orderDeclaredThisActivation: true,
                            }
                          : o
                      )
                    : p.operatives,
                  battleLog: autoDeclareEngage
                    ? [
                        ...p.battleLog,
                        `🛡️ 激活声明：【${activeOp.template.shortName}】切换为【▲ 交战状态】准备开火！`,
                      ].slice(-40)
                    : p.battleLog,
                };
              });
            }}
          >
            <span className="cmd-icon">🔫</span>
            <span className="cmd-title">射击</span>
            <span className="cmd-sub">
              {activeOp?.order === 'conceal' && !canChangeOrderNow && hasSilentWeapon
                ? '🔇静默 · 1点'
                : activeOp?.template.doubleShootOrFight && !activeOp.isCounteracting
                ? `1点 (${activeOp.shootCountThisActivation}/2)`
                : '1点'}
            </span>
          </button>

          <button
            id="cmd-charge-btn"
            type="button"
            className={`cmd-card-btn red ${
              gameState.actionMode === 'charge' ? 'selected-cmd' : ''
            }`}
            disabled={!canCharge}
            title={
              canCharge
                ? '发起冲锋贴身肉搏（移动+2"，1AP）'
                : !canActWithSelected
                ? '请等待轮到你激活且选择可行动特工'
                : engagedEnemies.length > 0
                ? '当前已贴身敌军，可直接点🗡️近战拼刀'
                : activeOp?.hasMovedThisActivation || activeOp?.hasDashedThisActivation
                ? '本轮已执行过移动或冲刺，无法再冲锋'
                : activeOp?.hasChargedThisTurn
                ? '本轮已冲锋过一次'
                : heavyShotLockedCharge
                ? '已使用重武器（Heavy）开火，本轮不可冲锋'
                : activeOp?.order === 'conceal' && !canConcealChargeNow && !canChangeOrderNow
                ? '处于▼隐蔽且已消耗 AP（无隐蔽冲锋特技），无法冲锋'
                : 'AP 不足 1 点'
            }
            onClick={() => {
              sfx.playClick();
              setShowInteractTray(false);
              setGameState((p) => {
                if (!p || !activeOp) return p;
                const autoDeclareEngageForCharge =
                  canChangeOrderNow &&
                  activeOp.order === 'conceal' &&
                  !canConcealChargeNow;
                return {
                  ...p,
                  actionMode: p.actionMode === 'charge' ? 'idle' : 'charge',
                  operatives: autoDeclareEngageForCharge
                    ? p.operatives.map((o) =>
                        o.uid === activeOp.uid
                          ? {
                              ...o,
                              order: 'engage',
                              orderDeclaredThisActivation: true,
                            }
                          : o
                      )
                    : p.operatives,
                  battleLog: autoDeclareEngageForCharge
                    ? [
                        ...p.battleLog,
                        `🛡️ 激活声明：【${activeOp.template.shortName}】高呼战吼切为【▲ 交战状态】发起冲锋！`,
                      ].slice(-40)
                    : p.battleLog,
                };
              });
            }}
          >
            <span className="cmd-icon">⚔️</span>
            <span className="cmd-title">冲锋</span>
            <span className="cmd-sub">
              {activeOp
                ? `${activeOp.template.move + 2}" ${
                    activeOp.order === 'conceal' && canConcealChargeNow
                      ? '隐蔽突袭'
                      : '突进'
                  } · 1点`
                : '1点'}
            </span>
          </button>

          <button
            id="cmd-fight-btn"
            type="button"
            className={`cmd-card-btn slate ${
              gameState.actionMode === 'fight' ? 'selected-cmd' : ''
            }`}
            disabled={!canFight}
            title={
              canFight
                ? '对 1" 交战区内的敌军发起肉搏近战（1AP）'
                : !canActWithSelected
                ? '请等待轮到你激活且选择可行动特工'
                : engagedEnemies.length === 0
                ? '当前 1" 交战区内没有敌军，请先使用⚔️冲锋贴身'
                : activeOp && activeOp.fightCountThisActivation >= maxFights
                ? '本轮激活近战次数已达上限'
                : 'AP 不足 1 点'
            }
            onClick={() => {
              sfx.playClick();
              setShowInteractTray(false);
              if (engagedEnemies.length === 1) {
                handleSelectFightTarget(engagedEnemies[0].uid);
              } else {
                setGameState((p) => (p ? { ...p, actionMode: 'fight' } : p));
              }
            }}
          >
            <span className="cmd-icon">🗡️</span>
            <span className="cmd-title">近战</span>
            <span className="cmd-sub">
              {canFight ? '贴身拼刀 · 1点' : '需1"贴身'}
            </span>
          </button>

          <button
            id="cmd-interact-btn"
            type="button"
            className={`cmd-card-btn cream ${
              showInteractTray ||
              gameState.actionMode === 'fall_back' ||
              gameState.actionMode === 'unique_action' ||
              gameState.actionMode === 'throw_smoke' ||
              gameState.actionMode === 'throw_eq_frag' ||
              gameState.actionMode === 'place_eq_barricade'
                ? 'selected-cmd'
                : ''
            }`}
            disabled={
              !canActWithSelected ||
              ((activeOp?.ap ?? 0) < 1 && !hasZeroApActionReady)
            }
            title={
              !canActWithSelected
                ? '请等待轮到你激活且选择可行动特工'
                : (activeOp?.ap ?? 0) < 1 && !hasZeroApActionReady
                ? 'AP 不足 1 点且当前无可用 0AP 专属技能'
                : '查看/释放角色专属技能、团队装备、任务交互与警戒撤退'
            }
            onClick={() => {
              sfx.playClick();
              setShowSquadDrawer(false);
              setShowInteractTray((v) => !v);
            }}
          >
            <span className="cmd-icon">⚙️</span>
            <span className="cmd-title">
              <span className="cmd-title-desktop">技能</span>
              <span className="cmd-title-mobile">技能 / 道具</span>
            </span>
            <span className="cmd-sub">
              {(() => {
                if (!activeOp) return '专长 · 装备 · 夺点';
                if (activeOp.ap < 1 && hasZeroApActionReady) {
                  return '⚡0AP特技可用';
                }
                const readyUa = activeOp.template.uniqueActions.find(
                  (u) =>
                    !activeOp.usedOnceBattleActions.includes(u.id) &&
                    !activeOp.usedOnceTurnActions.includes(u.id)
                );
                if (readyUa) {
                  const cleanUa = readyUa.name
                    .replace(/\s*[（(].*?[）)]/g, '')
                    .trim();
                  const labelUa =
                    cleanUa.length <= 7 ? cleanUa : `${cleanUa.slice(0, 6)}…`;
                  return cleanUa.length <= 4
                    ? `⚡${labelUa} · 装备`
                    : `⚡${labelUa}`;
                }
                if (!activeOp.template.isBeastOrDrone) {
                  const readyEq = currentTeamForHud.equipment.find((eqId) => {
                    const m = getEquipmentRichMeta(eqId);
                    return (
                      m.isActive &&
                      !currentTeamForHud.usedEquipmentIds.includes(eqId)
                    );
                  });
                  if (readyEq) {
                    const m = getEquipmentRichMeta(readyEq);
                    const cleanEq = m.card.name
                      .replace(/\s*[（(].*?[）)]/g, '')
                      .trim();
                    const labelEq =
                      cleanEq.length <= 7 ? cleanEq : `${cleanEq.slice(0, 6)}…`;
                    return cleanEq.length <= 4
                      ? `${m.card.icon}${labelEq} · 动作`
                      : `${m.card.icon}${labelEq}`;
                  }
                }
                return '撤退 · 警戒 · 夺点';
              })()}
            </span>
          </button>

          <button
            id="cmd-end-turn-btn"
            type="button"
            className="cmd-card-btn lime"
            disabled={!canActWithSelected}
            onClick={() => {
              pushUndoSnapshot(gameState);
              sfx.playClick();
              setShowInteractTray(false);
              setShowSquadDrawer(false);
              if (activeOp) {
                setGameState((p) => {
                  if (!p) return p;
                  return withBootcampCheck(
                    advanceTurnAfterActivation(
                      p,
                      activeOp.uid,
                      p.isCounteractWindow
                    )
                  );
                });
              }
            }}
          >
            <span className="cmd-icon">✔</span>
            <span className="cmd-title">
              <span className="cmd-title-desktop">
                {gameState.isCounteractWindow ? '完反制' : '结束'}
              </span>
              <span className="cmd-title-mobile">
                {gameState.isCounteractWindow ? '完成反制' : '结束行动'}
              </span>
            </span>
            <span className="cmd-sub">轮换下一特工</span>
          </button>
        </div>
      </footer>
      </div>

      {/* VIEWPORT-FIXED SPECIALIST SKILLS & EQUIPMENT TRAY (escapes .battle-action-panels overflow & Glass backdrop-filter) */}
      {activeOp &&
        gameState.phase === 'firefight' &&
        showInteractTray &&
        canActWithSelected && (
          <>
            <div
              className="interact-tray-backdrop"
              aria-hidden="true"
              onClick={() => setShowInteractTray(false)}
            />
            <div
              className="contextual-subtray interact-tray"
              role="dialog"
              aria-label="技能与装备操作抽屉"
            >
              <div className="interact-tray-header">
                <span className="subtray-label">
                  【{activeOp.template.shortName}】特殊行动 · 共享装备与战术动作
                </span>
                <div className="interact-tray-head-btns">
                  <button
                    type="button"
                    className="wg-inline-link-btn"
                    onClick={() => {
                      setShowInteractTray(false);
                      setShowWargearGuide(true);
                    }}
                  >
                    双方数据卡与装备 ▸
                  </button>
                  <button
                    type="button"
                    className="wg-inline-close-btn"
                    onClick={() => setShowInteractTray(false)}
                  >
                    收起 ✕
                  </button>
                </div>
              </div>

              {activeInteractRule && (
                <KtRuleFocusCard
                  entry={activeInteractRule}
                  canGoBack={interactRuleStack.length > 1}
                  onBack={handleInteractRuleBack}
                  onClose={handleInteractRuleClose}
                  onSelectTerm={handleSelectInteractTerm}
                />
              )}

              <div className="interact-cards-grid">
                {/* 1. Operative Specialist Unique Actions FIRST */}
                {activeOp.template.uniqueActions.map((ua) => {
                  const um = getUniqueActionRichMeta(ua);
                  const usedTurn = activeOp.usedOnceTurnActions.includes(ua.id);
                  const usedBattle = activeOp.usedOnceBattleActions.includes(ua.id);
                  const disabled =
                    activeOp.ap < ua.apCost || usedTurn || usedBattle;
                  const triggerUniqueAction = () => {
                    if (disabled) return;
                    setShowInteractTray(false);
                    if (ua.effectType === 'squig_boom') {
                      pushUndoSnapshot(gameState);
                      sfx.playExplosion();
                      setGameState((p) =>
                        p
                          ? withBootcampCheck(
                              resolvePostActionLifecycle(
                                performUniqueActionImmediate(
                                  p,
                                  activeOp.uid,
                                  ua.id,
                                  activeOp.x,
                                  activeOp.y
                                ),
                                activeOp.uid
                              )
                            )
                          : p
                      );
                    } else {
                      setGameState((p) =>
                        p
                          ? {
                              ...p,
                              actionMode: 'unique_action',
                              selectedUniqueActionId: ua.id,
                            }
                          : p
                      );
                    }
                  };
                  return (
                    <div
                      key={ua.id}
                      id={`interact-ua-${ua.id}`}
                      role="button"
                      tabIndex={disabled ? -1 : 0}
                      aria-disabled={disabled}
                      className={`wargear-tray-card specialist${disabled ? ' is-disabled' : ''}`}
                      style={
                        disabled
                          ? { opacity: 0.48, cursor: 'not-allowed' }
                          : { cursor: 'pointer' }
                      }
                      onClick={triggerUniqueAction}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          triggerUniqueAction();
                        }
                      }}
                    >
                      <div className="wtc-top">
                        <span className="wtc-title ktcn-ability-name">
                          {stripLeadingEmojiNoise(ua.name)}
                        </span>
                        <span className="ktcn-status-pills">
                          <span className="ktcn-ap-badge">{ua.apCost}AP</span>
                          <span
                            className={`ktcn-usage-tag ${
                              usedBattle || usedTurn ? 'is-used' : 'is-available'
                            }`}
                          >
                            {usedBattle
                              ? '已用'
                              : usedTurn
                              ? '本轮已用'
                              : um.limitLabel}
                          </span>
                        </span>
                      </div>
                      <div className="wtc-meta">
                        {stripLeadingEmojiNoise(um.rangeLabel)}
                      </div>
                      <div className="wtc-desc">
                        <KtTermText
                          text={stripLeadingEmojiNoise(ua.description)}
                          onSelectTerm={handleSelectInteractTerm}
                          activeEntryId={activeInteractRule?.id ?? null}
                        />
                      </div>
                    </div>
                  );
                })}

                {/* 2. Team Shared Universal Equipment Active Items */}
                {!activeOp.template.isBeastOrDrone &&
                  currentTeamForHud.equipment.map((eqId) => {
                    const em = getEquipmentRichMeta(eqId);
                    if (!em.isActive) return null;
                    const isUsed =
                      currentTeamForHud.usedEquipmentIds.includes(eqId);
                    const disabled = activeOp.ap < 1 || isUsed;
                    const triggerEquipment = () => {
                      if (disabled) return;
                      setShowInteractTray(false);
                      if (eqId === 'eq_med_stimms') {
                        pushUndoSnapshot(gameState);
                        sfx.playStormOrBuff();
                        setGameState((p) =>
                          p
                            ? withBootcampCheck(
                                resolvePostActionLifecycle(
                                  performEquipmentAction(
                                    p,
                                    activeOp.uid,
                                    'eq_med_stimms',
                                    activeOp.x,
                                    activeOp.y
                                  ),
                                  activeOp.uid
                                )
                              )
                            : p
                        );
                      } else {
                        const modeMap: Record<string, GameState['actionMode']> = {
                          eq_smoke_grenade: 'throw_smoke',
                          eq_frag_pack: 'throw_eq_frag',
                          eq_barricade: 'place_eq_barricade',
                        };
                        setGameState((p) =>
                          p ? { ...p, actionMode: modeMap[eqId] || 'idle' } : p
                        );
                      }
                    };
                    return (
                      <div
                        key={eqId}
                        id={`interact-eq-${eqId}`}
                        role="button"
                        tabIndex={disabled ? -1 : 0}
                        aria-disabled={disabled}
                        className={`wargear-tray-card equipment${disabled ? ' is-disabled' : ''}`}
                        style={
                          disabled
                            ? { opacity: 0.48, cursor: 'not-allowed' }
                            : { cursor: 'pointer' }
                        }
                        onClick={triggerEquipment}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            triggerEquipment();
                          }
                        }}
                      >
                        <div className="wtc-top">
                          <span className="wtc-title ktcn-ability-name">
                            {stripLeadingEmojiNoise(em.card.name)}
                          </span>
                          <span className="ktcn-status-pills">
                            <span className="ktcn-ap-badge">1AP</span>
                            <span
                              className={`ktcn-usage-tag ${
                                isUsed ? 'is-used' : 'is-available'
                              }`}
                            >
                              {isUsed ? '已用' : '限1次'}
                            </span>
                          </span>
                        </div>
                        <div className="wtc-meta">
                          {stripLeadingEmojiNoise(em.shortSpec)}
                        </div>
                        <div className="wtc-desc">
                          <KtTermText
                            text={stripLeadingEmojiNoise(em.card.summary)}
                            onSelectTerm={handleSelectInteractTerm}
                            activeEntryId={activeInteractRule?.id ?? null}
                          />
                        </div>
                      </div>
                    );
                  })}

                {/* 3. Objective Mission Action */}
                {nearbyControllableObj && !activeOp.template.isBeastOrDrone && (() => {
                  const disabled = activeOp.ap < 1;
                  const triggerObjective = () => {
                    if (disabled) return;
                    pushUndoSnapshot(gameState);
                    sfx.playStormOrBuff();
                    setShowInteractTray(false);
                    setGameState((p) =>
                      p
                        ? withBootcampCheck(
                            resolvePostActionLifecycle(
                              performObjectiveMissionAction(
                                p,
                                activeOp.uid,
                                nearbyControllableObj.id
                              ),
                              activeOp.uid
                            )
                          )
                        : p
                    );
                  };
                  return (
                    <div
                      role="button"
                      tabIndex={disabled ? -1 : 0}
                      aria-disabled={disabled}
                      className={`wargear-tray-card mission${disabled ? ' is-disabled' : ''}`}
                      style={
                        disabled
                          ? { opacity: 0.48, cursor: 'not-allowed' }
                          : { cursor: 'pointer' }
                      }
                      onClick={triggerObjective}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          triggerObjective();
                        }
                      }}
                    >
                      <div className="wtc-top">
                        <span className="wtc-title ktcn-ability-name">
                          点 {nearbyControllableObj.id}：
                          {stripLeadingEmojiNoise(
                            gameState.critOp.missionActionName ?? '任务交互'
                          )}
                        </span>
                        <span className="ktcn-status-pills">
                          <span className="ktcn-ap-badge">1AP</span>
                          <span className="ktcn-usage-tag is-available">主任务</span>
                        </span>
                      </div>
                      <div className="wtc-desc">
                        <KtTermText
                          text={stripLeadingEmojiNoise(gameState.critOp.shortRule)}
                          onSelectTerm={handleSelectInteractTerm}
                          activeEntryId={activeInteractRule?.id ?? null}
                        />
                      </div>
                    </div>
                  );
                })()}

                {/* 4. Gallowdark Hatchway Open/Close */}
                {nearbyDoor && (() => {
                  const disabled = activeOp.ap < 1;
                  const triggerDoor = () => {
                    if (disabled) return;
                    pushUndoSnapshot(gameState);
                    sfx.playHatchToggle();
                    setShowInteractTray(false);
                    setGameState((p) =>
                      p
                        ? withBootcampCheck(
                            resolvePostActionLifecycle(
                              toggleHatchwayDoor(p, activeOp.uid, nearbyDoor.id),
                              activeOp.uid
                            )
                          )
                        : p
                    );
                  };
                  return (
                    <div
                      role="button"
                      tabIndex={disabled ? -1 : 0}
                      aria-disabled={disabled}
                      className={`wargear-tray-card mission${disabled ? ' is-disabled' : ''}`}
                      style={
                        disabled
                          ? { opacity: 0.48, cursor: 'not-allowed' }
                          : { cursor: 'pointer' }
                      }
                      onClick={triggerDoor}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          triggerDoor();
                        }
                      }}
                    >
                      <div className="wtc-top">
                        <span className="wtc-title ktcn-ability-name">
                          {nearbyDoor.isOpen ? '关闭' : '打开'}【
                          {stripLeadingEmojiNoise(nearbyDoor.name)}】
                        </span>
                        <span className="ktcn-status-pills">
                          <span className="ktcn-ap-badge">1AP</span>
                          <span className="ktcn-usage-tag is-available">舱门机关</span>
                        </span>
                      </div>
                      <div className="wtc-desc">
                        <KtTermText
                          text="开门打通射击视线与冲锋走廊；关门阻断敌军火力与移动路线。"
                          onSelectTerm={handleSelectInteractTerm}
                          activeEntryId={activeInteractRule?.id ?? null}
                        />
                      </div>
                    </div>
                  );
                })()}

                {/* 5. 2AP Fall Back when engaged in melee */}
                {engagedEnemies.length > 0 && (() => {
                  const disabled = !canFallBack;
                  const triggerFallBack = () => {
                    if (disabled) return;
                    setShowInteractTray(false);
                    setGameState((p) =>
                      p ? { ...p, actionMode: 'fall_back' } : p
                    );
                  };
                  return (
                    <div
                      role="button"
                      tabIndex={disabled ? -1 : 0}
                      aria-disabled={disabled}
                      className={`wargear-tray-card mission${disabled ? ' is-disabled' : ''}`}
                      style={
                        disabled
                          ? { opacity: 0.48, cursor: 'not-allowed' }
                          : { cursor: 'pointer' }
                      }
                      onClick={triggerFallBack}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          triggerFallBack();
                        }
                      }}
                    >
                      <div className="wtc-top">
                        <span className="wtc-title ktcn-ability-name">战术撤退</span>
                        <span className="ktcn-status-pills">
                          <span className="ktcn-ap-badge">2AP</span>
                          <span className="ktcn-usage-tag is-available">脱离近战</span>
                        </span>
                      </div>
                      <div className="wtc-desc">
                        <KtTermText
                          text='撤出敌军 1" 控制范围脱离肉搏，使友军重获对该敌军的远程射击资格。'
                          onSelectTerm={handleSelectInteractTerm}
                          activeEntryId={activeInteractRule?.id ?? null}
                        />
                      </div>
                    </div>
                  );
                })()}

                {/* 6. 1AP Guard Overwatch */}
                {!gameState.isCounteractWindow &&
                  usableRangedWeapons.length > 0 &&
                  engagedEnemies.length === 0 && (() => {
                    const disabled =
                      activeOp.ap < 1 ||
                      activeOp.onGuard ||
                      (activeOp.order === 'conceal' && !canChangeOrderNow);
                    const triggerGuard = () => {
                      if (disabled) return;
                      pushUndoSnapshot(gameState);
                      sfx.playClick();
                      setShowInteractTray(false);
                      setGameState((p) =>
                        p ? enterGuardOverwatch(p, activeOp.uid) : p
                      );
                    };
                    return (
                      <div
                        role="button"
                        tabIndex={disabled ? -1 : 0}
                        aria-disabled={disabled}
                        className={`wargear-tray-card basic${disabled ? ' is-disabled' : ''}`}
                        style={
                          disabled
                            ? { opacity: 0.48, cursor: 'not-allowed' }
                            : { cursor: 'pointer' }
                        }
                        onClick={triggerGuard}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            triggerGuard();
                          }
                        }}
                      >
                        <div className="wtc-top">
                          <span className="wtc-title ktcn-ability-name">警戒架枪</span>
                          <span className="ktcn-status-pills">
                            <span className="ktcn-ap-badge">1AP</span>
                            <span
                              className={`ktcn-usage-tag ${
                                activeOp.onGuard ? 'is-used' : 'is-available'
                              }`}
                            >
                              {activeOp.onGuard ? '已戒备' : '反应射击'}
                            </span>
                          </span>
                        </div>
                        <div className="wtc-desc">
                          <KtTermText
                            text='转为▲ 交战戒备待命：敌方特工在 12" 视线内暴露移动时自动触发一次反应射击。'
                            onSelectTerm={handleSelectInteractTerm}
                            activeEntryId={activeInteractRule?.id ?? null}
                          />
                        </div>
                      </div>
                    );
                  })()}
              </div>
            </div>
          </>
        )}

      {/* VIEWPORT-FIXED MOBILE SQUAD STRIP (click-outside dismissible) */}
      {showSquadDrawer && (
        <>
          <div
            className="interact-tray-backdrop"
            aria-hidden="true"
            onClick={() => setShowSquadDrawer(false)}
          />
          <div
            className="mobile-squad-strip"
            role="dialog"
            aria-label="小队成员切换"
          >
            {gameState.operatives
              .filter((o) => o.side === currentTeamForHud.side && o.hp > 0)
              .map((op) => (
                <button
                  key={op.uid}
                  type="button"
                  className={`mob-squad-chip ${
                    op.uid === gameState.selectedOperativeId ? 'active' : ''
                  } ${op.activatedThisTurn ? 'done' : ''}`}
                  onClick={() => {
                    handleSelectOperative(op.uid);
                    setShowSquadDrawer(false);
                  }}
                >
                  <img
                    src={getOperativeDataUrl(
                      op.template,
                      true,
                      getSkinIdForSide(op.side)
                    )}
                    alt={op.template.shortName}
                    className="kt-pixel-img"
                  />
                  <span>{op.template.shortName}</span>
                </button>
              ))}
          </div>
        </>
      )}

      {/* SLEEK 1-TAP TACTICAL MENU SHEET (Holds secondary bars cleanly off the battlefield!) */}
      {showBattleMenu && (
        <div
          className="battle-menu-backdrop"
          onClick={() => {
            setShowBattleMenu(false);
            setShowQuickChat(false);
          }}
        >
          <div
            className="battle-menu-sheet"
            role="dialog"
            aria-label="战术菜单"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bms-header">
              <div className="bms-title-wrap">
                <div className="bms-title">
                  {gameState.puzzleMeta
                    ? `🧩 ${gameState.puzzleMeta.title}`
                    : `🦅 ${gameState.killzone.name}`}
                  {gameState.roomCode ? ` · [${gameState.roomCode}]` : ''}
                </div>
                <div className="bms-sub">
                  {gameState.critOp.name} · 蓝 {gameState.player.roster.name.split(' · ')[0]} vs 红{' '}
                  {gameState.enemy.roster.name.split(' · ')[0]}
                </div>
              </div>
              <button
                type="button"
                className="bms-close-btn"
                onClick={() => {
                  setShowBattleMenu(false);
                  setShowQuickChat(false);
                }}
                aria-label="关闭战术菜单"
              >
                ✕
              </button>
            </div>

            {/* Dual UI Style Switcher inside Battle */}
            <div className="bms-section">
              <div className="bms-section-label">🎨 界面风格实时切换</div>
              <div className="bms-theme-segmented">
                <button
                  type="button"
                  className={`bms-theme-opt ${uiTheme === 'arcade' ? 'active' : ''}`}
                  onClick={() => handleSelectUiTheme('arcade')}
                >
                  ☀️ 方案A · 明快手游
                </button>
                <button
                  type="button"
                  className={`bms-theme-opt ${uiTheme === 'glass' ? 'active' : ''}`}
                  onClick={() => handleSelectUiTheme('glass')}
                >
                  🌙 方案B · 极简悬浮
                </button>
              </div>
            </div>

            {/* Piece Render Style Switcher inside Battle Menu */}
            <div className="bms-section">
              <div className="bms-section-label">棋子表现形式（俯视圆盘 / 立绘）</div>
              <div className="bms-theme-segmented">
                <button
                  id="bms-piece-token-btn"
                  type="button"
                  className={`bms-theme-opt ${pieceStyle === 'token' ? 'active' : ''}`}
                  onClick={() => handleSelectPieceStyle('token')}
                >
                  圆盘 · 战术图例
                </button>
                <button
                  id="bms-piece-chibi-btn"
                  type="button"
                  className={`bms-theme-opt ${pieceStyle === 'chibi' ? 'active' : ''}`}
                  onClick={() => handleSelectPieceStyle('chibi')}
                >
                  立绘 · 像素小人
                </button>
              </div>
            </div>

            {/* Live Winrate Meter */}
            <div className="bms-section">
              <div className="winrate-meter-wrap">
                <div className="winrate-labels">
                  <span className="wr-blue">🔵 {matchAdv.playerWinPct}%</span>
                  <span className="wr-mid">⚖️ {matchAdv.statusLabel}</span>
                  <span className="wr-red">{100 - matchAdv.playerWinPct}% 🔴</span>
                </div>
                <div className="winrate-bar-track">
                  <div
                    className="winrate-bar-blue"
                    style={{ width: `${matchAdv.playerWinPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Active Stacked Ploys */}
            {(gameState.player.activePloys.length > 0 ||
              gameState.enemy.activePloys.length > 0) && (
              <div className="bms-section">
                <div className="active-ploys-combo-strip">
                  {gameState.player.activePloys.length > 0 && (
                    <div className="ap-side-group blue">
                      <span className="ap-side-lbl">🔵 蓝方团策：</span>
                      {gameState.player.activePloys.map((pid) => {
                        const pc = gameState.player.roster.ploys.find((x) => x.id === pid);
                        return (
                          <span key={pid} className="ap-ploy-tag blue">
                            {pc ? pc.name : pid}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {gameState.enemy.activePloys.length > 0 && (
                    <div className="ap-side-group red">
                      <span className="ap-side-lbl">🔴 红方团策：</span>
                      {gameState.enemy.activePloys.map((pid) => {
                        const pc = gameState.enemy.roster.ploys.find((x) => x.id === pid);
                        return (
                          <span key={pid} className="ap-ploy-tag red">
                            {pc ? pc.name : pid}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Quick Tactical Actions Grid */}
            <div className="bms-actions-grid">
              <button
                type="button"
                className="bms-action-btn"
                onClick={() => {
                  sfx.playClick();
                  setShowBattleMenu(false);
                  setShowPloys(true);
                }}
              >
                🏳️ 团策手牌 (⚡{currentTeamForHud.cp}CP)
              </button>

              <button
                id="open-wargear-guide-btn"
                type="button"
                className="bms-action-btn"
                onClick={() => {
                  sfx.playClick();
                  setShowBattleMenu(false);
                  setShowWargearGuide(true);
                }}
              >
                双方数据卡与装备 ▸
              </button>

              <button
                id="open-mission-intel-btn"
                type="button"
                className="bms-action-btn"
                onClick={() => {
                  sfx.playClick();
                  setShowBattleMenu(false);
                  setShowMissionIntel(true);
                }}
              >
                🃏 任务与暗牌 ({currentTeamForHud.score.tacVp}/6)
              </button>

              <button
                id="chess-chat-btn"
                type="button"
                className={`bms-action-btn ${showQuickChat ? 'active' : ''}`}
                disabled={gameState.screen !== 'battle'}
                onClick={() => {
                  sfx.playClick();
                  setShowQuickChat((v) => !v);
                }}
              >
                💬 快捷喊话
              </button>

              {gameState.mode === 'pve' && (
                <button
                  id="open-llm-config-btn"
                  type="button"
                  className={`bms-action-btn ${llmConfig.enabled ? 'active' : ''}`}
                  onClick={() => {
                    sfx.playClick();
                    setShowBattleMenu(false);
                    setShowLlmConfig(true);
                  }}
                >
                  {llmConfig.enabled ? '🤖 AI模型:开' : '🤖 AI 模型'}
                </button>
              )}

              <button
                id="open-codex-battle-btn"
                type="button"
                className="bms-action-btn"
                onClick={() => {
                  sfx.playClick();
                  setShowBattleMenu(false);
                  setShowCodex(true);
                }}
              >
                📖 桌面对照
              </button>

              <button
                id="toggle-guided-tutorial-btn"
                type="button"
                className={`bms-action-btn ${
                  gameState.tutorial?.active ? 'active' : ''
                }`}
                onClick={() => {
                  sfx.playClick();
                  setShowBattleMenu(false);
                  setGameState((p) => {
                    if (!p) return p;
                    const turnOn = !p.tutorial?.active;
                    if (turnOn) {
                      platformStorage.removeItem('kt_tutorial_dismissed');
                    } else {
                      platformStorage.setItem('kt_tutorial_dismissed', '1');
                    }
                    return {
                      ...p,
                      tutorial: turnOn
                        ? {
                            active: true,
                            step: 1,
                            completedSteps:
                              p.tutorial && p.tutorial.completedSteps.length < 3
                                ? p.tutorial.completedSteps
                                : [],
                          }
                        : {
                            active: false,
                            step: p.tutorial?.step ?? 4,
                            completedSteps: p.tutorial?.completedSteps ?? [],
                          },
                    };
                  });
                }}
              >
                🎓 教学引导{gameState.tutorial?.active ? ':开' : ''}
              </button>

              <button
                type="button"
                className="bms-action-btn"
                onClick={() => {
                  sfx.muted = !soundMuted;
                  setSoundMuted(sfx.muted);
                }}
              >
                {soundMuted ? '🔇 音效:关' : '🔊 音效:开'}
              </button>

              <button
                id="battle-bgm-mute-btn"
                type="button"
                className="bms-action-btn"
                onClick={() => {
                  const next = !bgmMuted;
                  sfx.setBgmMuted(next);
                  setBgmMuted(next);
                }}
              >
                {bgmMuted ? '🔇 背景音:关' : '🎵 背景音:开'}
              </button>
            </div>

            {/* Inline Quick-Chat Phrase Picker when 💬 快捷喊话 is toggled */}
            {showQuickChat && (
              <div className="bms-chat-grid">
                {QUICK_CHAT_PHRASES.map((ph, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="qc-phrase-btn"
                    onClick={() => handleSendQuickChat(ph)}
                  >
                    {ph}
                  </button>
                ))}
              </div>
            )}

            {/* Match Control Footer: Draw / Resign / Back to Hub */}
            <div className="bms-footer-row">
              {!gameState.puzzleMeta && (
                <button
                  id="chess-draw-btn"
                  type="button"
                  className="bms-footer-btn"
                  disabled={gameState.screen !== 'battle'}
                  onClick={() => {
                    sfx.playClick();
                    setShowBattleMenu(false);
                    setGameState((p) =>
                      p ? resignOrDrawMatch(p, 'agreed_draw') : p
                    );
                  }}
                >
                  🤝 议和
                </button>
              )}

              <button
                id="chess-resign-btn"
                type="button"
                className="bms-footer-btn danger"
                disabled={gameState.screen !== 'battle'}
                onClick={() => {
                  sfx.playClick();
                  setShowBattleMenu(false);
                  setGameState((p) => {
                    if (!p) return p;
                    if (p.puzzleMeta || p.bootcampStageId) {
                      return finalizeBattle(p, 'puzzle_failed');
                    }
                    const resignOutcome =
                      p.mode === 'pvp' && p.activeTurnSide === 'enemy'
                        ? 'resign_enemy'
                        : 'resign_player';
                    return resignOrDrawMatch(p, resignOutcome);
                  });
                }}
              >
                🏳️ 认输
              </button>

              <button
                type="button"
                className="bms-footer-btn"
                onClick={() => {
                  sfx.playClick();
                  setShowBattleMenu(false);
                  setGameState(null);
                }}
              >
                🏛️ 返回大厅
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODALS */}
      {gameState.phase === 'strategy' &&
        !gameState.strategyInfo.decided &&
        gameState.screen === 'battle' && (
          <InitiativeModal
            state={gameState}
            onRollInitiative={(isReroll) =>
              setGameState((p) => (p ? rollInitiativeDice(p, isReroll) : p))
            }
            onConfirmInitiative={(chosenFirst) =>
              setGameState((p) =>
                p ? confirmInitiativeChoice(p, chosenFirst) : p
              )
            }
          />
        )}

      {inspectOp && (
        <OperativeDetailModal
          template={inspectOp.template}
          liveInstance={inspectOp}
          factionLabel={
            inspectOp.side === 'player'
              ? `蓝方 · ${gameState.player.roster.name}`
              : `红方 · ${gameState.enemy.roster.name}`
          }
          bannerColor={
            inspectOp.side === 'player'
              ? gameState.player.roster.themeColor
              : gameState.enemy.roster.themeColor
          }
          teamEquipment={
            inspectOp.side === 'player'
              ? gameState.player.equipment
              : gameState.enemy.equipment
          }
          usedEquipmentIds={
            inspectOp.side === 'player'
              ? gameState.player.usedEquipmentIds
              : gameState.enemy.usedEquipmentIds
          }
          onClose={() =>
            setGameState((p) => (p ? { ...p, inspectOperativeId: null } : p))
          }
        />
      )}

      {!isSplitScreen && shootingDockEl}

      {!isSplitScreen && meleeDockEl}

      {showPloys && (
        <PloysModal
          state={gameState}
          onActivatePloy={handleActivatePloy}
          onSelectSubOption={handleSelectSubOption}
          onClose={() => setShowPloys(false)}
        />
      )}

      {showMissionIntel && (
        <MissionIntelModal
          state={gameState}
          onRevealTacOp={handleRevealTacOp}
          onClose={() => setShowMissionIntel(false)}
        />
      )}

      {showWargearGuide && (
        <WargearGuideModal
          state={gameState}
          onSelectOperative={handleSelectOperative}
          onClose={() => setShowWargearGuide(false)}
        />
      )}

      {showCodex && (
        <TacticalLibraryModal
          initialTab="codex"
          initialKillzoneId={gameState.killzone.id}
          initialRosterId={gameState.player.roster.id}
          onClose={() => setShowCodex(false)}
        />
      )}

      {showLlmConfig && (
        <LlmAiConfigModal
          onSave={(cfg) => setLlmConfig(cfg)}
          onClose={() => setShowLlmConfig(false)}
        />
      )}

      {/* GAME OVER VICTORY SUMMARY MODAL WITH EXPLICIT END-REASON, MVP HIGHLIGHT & ELO SETTLEMENT */}
      {gameState.screen === 'gameover' && !minimizeGameOverModal && (
        <div className="kt-modal-backdrop">
          <div
            className="kt-parchment-modal"
            role="dialog"
            aria-label="战役终局战报"
          >
            <WingedSkullCrest variant="skull" />
            <div className="kt-crimson-banner">
              <span className="kt-rivet-dot" />
              <span>🏆 对弈收官结算说明 · BATTLE REPORT</span>
              <span className="kt-rivet-dot" />
            </div>

            <div className="gameover-reason-banner">
              <div className="gameover-reason-tag">
                {gameState.bootcampStageId &&
                gameState.winner === 'player'
                  ? '🎓 终局触发原因：新兵训练营实战科目全部达成！'
                  : gameState.bootcampStageId &&
                    (gameState.gameOverReason === 'puzzle_failed' ||
                      gameState.winner === 'enemy')
                  ? '⚠️ 终局触发原因：训练营特工阵亡或提前结束训练'
                  : gameState.gameOverReason === 'puzzle_solved'
                  ? '🧩 终局触发原因：达成实战残局一击破局目标！'
                  : gameState.gameOverReason === 'puzzle_failed'
                  ? '⚠️ 终局触发原因：残局关键特工阵亡或主动重开'
                  : gameState.gameOverReason === 'resign_player'
                  ? '🏳️ 终局触发原因：蓝方指挥官主动投子认负'
                  : gameState.gameOverReason === 'resign_enemy'
                  ? '🏳️ 终局触发原因：红方指挥官主动投子认负'
                  : gameState.gameOverReason === 'agreed_draw'
                  ? '🤝 终局触发原因：双方指挥官握手协议和棋'
                  : gameState.gameOverReason === 'wipeout_enemy'
                  ? '⚔️ 终局触发原因：敌方小队全员阵亡（战场清剿提前结束）'
                  : gameState.gameOverReason === 'wipeout_player'
                  ? '💀 终局触发原因：我方小队全员阵亡（部队覆灭提前结束）'
                  : gameState.gameOverReason === 'mutual_wipeout'
                  ? '💥 终局触发原因：双方最后一名特工同归于尽'
                  : '⏱️ 终局触发原因：全部 4 个转折点交火与占点任务完成'}
              </div>
              <p className="gameover-reason-desc">
                {gameState.gameOverSummary}
              </p>
            </div>

            {rewardSummary && (() => {
              const res = rewardSummary.result;
              const nextProfile = res.profile;
              const xpNeeded = getXpRequiredForNextLevel(nextProfile.level);
              const xpPct = Math.min(
                100,
                Math.round((nextProfile.xp / Math.max(1, xpNeeded)) * 100)
              );
              return (
                <div className="gameover-reward-banner">
                  <div className="grb-header">
                    <span className="grb-title">🎖️ 指挥官战备结算</span>
                    <span className="grb-level-pill">
                      Lv.{nextProfile.level} ·{' '}
                      {getCommanderLevelTitle(nextProfile.level)} (
                      {nextProfile.xp}/{xpNeeded} XP)
                    </span>
                  </div>

                  <div className="grb-pills-row">
                    <span className="grb-stat-chip gold">
                      获得军功 🪙 +{res.totalGoldGained}
                    </span>
                    <span className="grb-stat-chip xp">
                      经验 +{res.xpGained} XP
                    </span>
                    <span className="grb-stat-chip">
                      当前余额 🪙 {nextProfile.gold}
                    </span>
                  </div>

                  <div className="grb-xp-track">
                    <div
                      className="grb-xp-fill"
                      style={{ width: `${xpPct}%` }}
                    />
                  </div>

                  {res.levelsGained > 0 && (
                    <div className="grb-highlight-callout levelup">
                      🌟 指挥官等级提升！Lv.{rewardSummary.beforeLevel} → Lv.
                      {res.newLevel}（{getCommanderLevelTitle(res.newLevel)}），
                      额外获得升级里程碑军功 🪙 +{res.levelUpGold}！
                    </div>
                  )}

                  {res.unlockedCosmeticIds.length > 0 && (
                    <div className="grb-highlight-callout unlock">
                      🏅 首通解锁专属底座：
                      {res.unlockedCosmeticIds
                        .map((cid) => `【${getPedestalStyleById(cid).name}】`)
                        .join('、')}
                      ！前往大厅【涂装工坊】即可免费穿戴。
                    </div>
                  )}

                  {res.newlyClaimableChestTiers.length > 0 && (
                    <div className="grb-highlight-callout chest">
                      🎁 每日三胜战备箱已解锁第{' '}
                      {res.newlyClaimableChestTiers.join(' / ')} 档（今日累计{' '}
                      {nextProfile.dailyWinCount} 胜），返回大厅即可一键开箱！
                    </div>
                  )}

                  {res.antiFarmTriggered && (
                    <div className="grb-highlight-callout warn">
                      ⚠️ 第 1 轮 0 VP 零击杀秒投触发防刷保护：本次无军功金币与经验奖励。
                    </div>
                  )}
                </div>
              );
            })()}

            {eloDeltaSummary && (
              <div
                className={`gameover-elo-banner ${
                  eloDeltaSummary.delta > 0
                    ? 'gain'
                    : eloDeltaSummary.delta < 0
                    ? 'loss'
                    : 'even'
                }`}
              >
                <span className="ge-badge">
                  {eloDeltaSummary.badgeIcon} {eloDeltaSummary.danLabel} ·{' '}
                  {eloDeltaSummary.title}
                </span>
                <strong>
                  棋力积分：{eloDeltaSummary.beforeElo} → {eloDeltaSummary.afterElo}{' '}
                  (
                  {eloDeltaSummary.delta >= 0
                    ? `+${eloDeltaSummary.delta}`
                    : eloDeltaSummary.delta}
                  )
                </strong>
              </div>
            )}

            <h2 className="gameover-headline">
              {gameState.bootcampStageId && gameState.winner === 'player'
                ? '🎓 新兵训练营通关！'
                : gameState.gameOverReason === 'puzzle_solved' ||
                  gameState.gameOverReason === 'resign_enemy'
                ? '🏆 妙手破局 —— 蓝方杀戮小队获胜！'
                : gameState.gameOverReason === 'puzzle_failed' ||
                  gameState.gameOverReason === 'resign_player'
                ? '🩸 惜败收官 —— 红方杀戮小队获胜！'
                : gameState.gameOverReason === 'agreed_draw'
                ? '🤝 握手言和 —— 协议平局！'
                : getTotalVp(gameState.player) > getTotalVp(gameState.enemy)
                ? '🏆 帝皇见证 —— 蓝方杀戮小队获胜！'
                : getTotalVp(gameState.player) < getTotalVp(gameState.enemy)
                ? '🩸 血战终局 —— 红方杀戮小队获胜！'
                : '⚖️ 势均力敌 —— 惨烈平局！'}
            </h2>

            {/* Battle MVP Operative Highlight Card (Commercial Polish) */}
            {(() => {
              const sortedMvp = [...gameState.operatives].sort((a, b) => {
                const scoreA =
                  (a.killsCount ?? 0) * 14 +
                  (a.damageDealt ?? 0) +
                  (a.hp > 0 ? 4 : 0);
                const scoreB =
                  (b.killsCount ?? 0) * 14 +
                  (b.damageDealt ?? 0) +
                  (b.hp > 0 ? 4 : 0);
                return scoreB - scoreA;
              });
              const mvp = sortedMvp[0];
              if (!mvp) return null;
              return (
                <div className="gameover-mvp-card">
                  <img
                    src={getOperativeDataUrl(
                      mvp.template,
                      true,
                      getSkinIdForSide(mvp.side)
                    )}
                    alt={mvp.template.name}
                    className="kt-pixel-img mvp-avatar-img"
                  />
                  <div className="mvp-card-meta">
                    <div className="mvp-badge-line">
                      🏅 本场最佳特工 (MVP) ·{' '}
                      {mvp.side === 'player' ? '🔵 蓝方' : '🔴 红方'}
                    </div>
                    <div className="mvp-op-title">{mvp.template.name}</div>
                    <div className="mvp-stats-row">
                      <span>⚔️ 击杀特工：{mvp.killsCount ?? 0} 人</span>
                      <span>💥 累计输出：{mvp.damageDealt ?? 0} 点伤害</span>
                      <span>
                        ❤️ 终局状态：
                        {mvp.hp > 0
                          ? `存活 (${mvp.hp}/${mvp.maxHp} HP)`
                          : '壮烈牺牲'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="vp-summary-grid">
              <div className="vp-side-card player">
                <div className="vp-side-head">
                  🔵 蓝方 · {gameState.player.roster.name.split(' · ')[0]}
                </div>
                <div className="vp-big">{getTotalVp(gameState.player)} VP</div>
                <div className="vp-breakdown-rows">
                  <div>🚩 主任务占点：{gameState.player.score.critVp} / 6</div>
                  <div>🃏 战术卡暗牌：{gameState.player.score.tacVp} / 6</div>
                  <div>💀 歼灭击杀分：{gameState.player.score.killVp} / 6</div>
                  <div>
                    ⭐ 主攻暗牌奖励 (+50%)：+
                    {gameState.player.score.primaryBonusVp}
                  </div>
                  <div className="vp-survivors-line">
                    终局存活：
                    {
                      gameState.operatives.filter(
                        (o) => o.side === 'player' && o.hp > 0
                      ).length
                    }{' '}
                    / {gameState.player.startingOperatives} 人
                  </div>
                </div>
              </div>

              <div className="vp-side-card enemy">
                <div className="vp-side-head">
                  🔴 红方 · {gameState.enemy.roster.name.split(' · ')[0]}
                </div>
                <div className="vp-big">{getTotalVp(gameState.enemy)} VP</div>
                <div className="vp-breakdown-rows">
                  <div>🚩 主任务占点：{gameState.enemy.score.critVp} / 6</div>
                  <div>🃏 战术卡暗牌：{gameState.enemy.score.tacVp} / 6</div>
                  <div>💀 歼灭击杀分：{gameState.enemy.score.killVp} / 6</div>
                  <div>
                    ⭐ 主攻暗牌奖励 (+50%)：+
                    {gameState.enemy.score.primaryBonusVp}
                  </div>
                  <div className="vp-survivors-line">
                    终局存活：
                    {
                      gameState.operatives.filter(
                        (o) => o.side === 'enemy' && o.hp > 0
                      ).length
                    }{' '}
                    / {gameState.enemy.startingOperatives} 人
                  </div>
                </div>
              </div>
            </div>

            <div className="kt-coach-note" style={{ marginBottom: 14 }}>
              🎓 <strong>对弈收官规则说明：</strong>标准对局在<strong>完成第 4 转折点</strong>、<strong>任意一方全员阵亡</strong>或<strong>主动议和/认输</strong>时收官；军功金币、指挥官经验、残局与训练营首通均会自动同步至你的指挥官档案！
            </div>

            <div className="stage-btn-pair gameover-footer-actions">
              <button
                id="gameover-inspect-board-btn"
                type="button"
                className="cream-rivet-btn cancel-half-btn"
                onClick={() => setMinimizeGameOverModal(true)}
              >
                🗺️ 复盘终局棋盘
              </button>

              {gameState.bootcampStageId && (() => {
                const curStage = getBootcampStageById(gameState.bootcampStageId);
                const nextStage = curStage
                  ? BOOTCAMP_STAGES.find(
                      (s) => s.orderIndex === curStage.orderIndex + 1
                    )
                  : undefined;
                if (
                  Boolean(gameState.bootcampStageId && gameState.winner === 'player') &&
                  nextStage
                ) {
                  return (
                    <button
                      id="gameover-next-bootcamp-btn"
                      type="button"
                      className="ploy-cast-btn"
                      onClick={() => {
                        sfx.playStormOrBuff();
                        const nextRaw = buildBootcampStageState(nextStage.id);
                        handleStartBattle(nextRaw);
                      }}
                    >
                      ➡️ 下一关训练营 ({nextStage.orderIndex}/3)
                    </button>
                  );
                }
                if (curStage) {
                  return (
                    <button
                      id="gameover-retry-bootcamp-btn"
                      type="button"
                      className="ploy-cast-btn"
                      onClick={() => {
                        sfx.playStormOrBuff();
                        const retryRaw = buildBootcampStageState(curStage.id);
                        handleStartBattle(retryRaw);
                      }}
                    >
                      🔄 重练本课训练营
                    </button>
                  );
                }
                return null;
              })()}

              {gameState.puzzleMeta && (
                <button
                  id="gameover-retry-puzzle-btn"
                  type="button"
                  className="ploy-cast-btn"
                  onClick={() => {
                    sfx.playStormOrBuff();
                    const def = ENDGAME_PUZZLES.find(
                      (x) => x.meta.id === gameState.puzzleMeta?.id
                    );
                    if (def) {
                      const fresh = def.buildState();
                      handleStartBattle({
                        ...fresh,
                        clockConfig: {
                          enabled: false,
                          stepSeconds: 0,
                          reserveSeconds: 0,
                          blitzSeconds: 10,
                        },
                        turnClockSeconds: 0,
                      });
                    }
                  }}
                >
                  🔄 再闯一次本残局
                </button>
              )}

              <button
                id="gameover-return-setup-btn"
                type="button"
                className="kt-yellow-cta"
                onClick={() => setGameState(null)}
              >
                <span>🏛️ 返回对弈大厅</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DYNAMIC CONTEXT-FOLLOWING SPOTLIGHT COACH OVERLAY */}
      {gameState.tutorial?.active &&
        !inspectOp &&
        !showPloys &&
        !showMissionIntel &&
        !showWargearGuide &&
        !showCodex && (
          <GuidedTutorialOverlay
            state={gameState}
            onDismissTutorial={() => {
              platformStorage.setItem('kt_tutorial_dismissed', '1');
              setGameState((p) =>
                p
                  ? {
                      ...p,
                      tutorial: {
                        active: false,
                        step: p.tutorial?.step ?? 4,
                        completedSteps: p.tutorial?.completedSteps ?? [],
                      },
                    }
                  : p
              );
            }}
            onCompleteTutorial={() => {
              platformStorage.setItem('kt_tutorial_dismissed', '1');
              setGameState((p) =>
                p
                  ? {
                      ...p,
                      tutorial: {
                        active: false,
                        step: 4,
                        completedSteps: [1, 2, 3],
                      },
                      battleLog: [
                        ...p.battleLog,
                        '🎓 恭喜完成【新手蒙版引导】！随时可点击右上角【🎓 引导】重新唤出聚焦指引。',
                      ],
                    }
                  : p
              );
            }}
          />
        )}
    </div>
    {sceneTransitionCurtainNode}
    </>
  );
}

export default App;
