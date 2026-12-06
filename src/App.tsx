import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  EquipmentId,
  GameState,
  MovePreview,
  OrderState,
  PloyCard,
  TargetingPreview,
  TeamSide,
} from './types/game';
import {
  advanceTurnAfterActivation,
  applyDamageToOperative,
  checkTriggersAfterMoveOrDoor,
  commitStrategyPhaseToFirefight,
  computeMatchAdvantage,
  confirmDeploymentPhase,
  confirmInitiativeChoice,
  cycleDeploymentFormation,
  declareOperativeOrder,
  executeSingleAiActivation,
  finalizeBattle,
  getTotalVp,
  makeEffect,
  passCounteractWindow,
  performEquipmentAction,
  performObjectiveMissionAction,
  performUniqueActionImmediate,
  repositionDeploymentOperative,
  resignOrDrawMatch,
  resolvePostActionLifecycle,
  rollInitiativeDice,
  setTeamDeploymentOrder,
  toggleHatchwayDoor,
} from './engine/gameLogic';
import {
  autoCompleteMeleeDuel,
  createMeleePreview,
  createShootingPreview,
  executeMeleeAttackerRoll,
  executeMeleeDefenderRoll,
  executeShootingAttackRoll,
  executeShootingDefenseRoll,
  getBestMeleeWeapon,
  recomputeShootingOutcome,
  resolveMeleeStep,
  rollD6,
  rollDisgustinglyResilientForSequence,
} from './engine/combat';
import {
  distPoints,
  getBaseRadiusInches,
  getEnemiesInControlRange,
  getNearbyClosedOrOpenDoor,
  getObjectiveControlInfo,
  isPointInStorm,
} from './engine/geometry';
import { sfx } from './engine/sfx';
import { SetupScreen } from './components/SetupScreen';
import { BattlefieldCanvas } from './components/BattlefieldCanvas';
import { OperativeDetailModal } from './components/OperativeDetailModal';
import { MeleeModal, ShootingModal } from './components/CombatModals';
import { InitiativeModal } from './components/InitiativeModal';
import { GuidedTutorialOverlay } from './components/GuidedTutorialOverlay';
import { WargearGuideModal } from './components/WargearGuideModal';
import {
  CodexModal,
  MissionIntelModal,
  PloysModal,
} from './components/CardsAndCodexModal';
import {
  getEquipmentRichMeta,
  getOperativeWargearTags,
  getUniqueActionRichMeta,
} from './data/equipment';
import {
  ENDGAME_PUZZLES,
  QUICK_CHAT_PHRASES,
  getRankInfoFromElo,
  loadCommanderProfile,
  pickAiReplyPhrase,
  recordMatchOutcomeToProfile,
} from './data/matchmaking';
import { getOperativeDataUrl } from './renderer/pixelSprites';
import './index.css';

export function App() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [showPloys, setShowPloys] = useState(false);
  const [showMissionIntel, setShowMissionIntel] = useState(false);
  const [showWargearGuide, setShowWargearGuide] = useState(false);
  const [showCodex, setShowCodex] = useState(false);
  const [showInteractTray, setShowInteractTray] = useState(false);
  const [showSquadDrawer, setShowSquadDrawer] = useState(false);
  const [minimizeGameOverModal, setMinimizeGameOverModal] = useState(false);
  const [soundMuted, setSoundMuted] = useState(sfx.muted);

  // Chess / Go Competitive Match State: Undo Stack, Byo-yomi Clock, Quick Chat, Puzzle Hint & ELO Settlement
  const [undoStack, setUndoStack] = useState<GameState[]>([]);
  const [undosRemaining, setUndosRemaining] = useState<number>(2);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number>(0);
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

  const lastPushedVersionRef = useRef<number>(0);
  const recordedGameOverRef = useRef<boolean>(false);

  const pushUndoSnapshot = useCallback((snapshot: GameState | null) => {
    if (!snapshot || snapshot.mode === 'online_pvp' || snapshot.screen !== 'battle') {
      return;
    }
    setUndoStack((prev) => [
      ...prev.slice(-5),
      {
        ...snapshot,
        shootingModal: null,
        meleeModal: null,
      },
    ]);
  }, []);

  const handleUndoMove = useCallback(() => {
    sfx.playClick();
    setShowInteractTray(false);
    setUndoStack((prevStack) => {
      if (prevStack.length === 0) return prevStack;
      const restored = prevStack[prevStack.length - 1];
      setUndosRemaining((rem) =>
        restored.isRankedMatch ? Math.max(0, rem - 1) : rem
      );
      setGameState((cur) => ({
        ...restored,
        stateVersion: (cur?.stateVersion ?? restored.stateVersion) + 1,
        shootingModal: null,
        meleeModal: null,
        aiBanner: null,
        battleLog: [
          ...restored.battleLog,
          '↩️ 发动【悔棋】撤回上一手落子，重新推演战术！',
        ].slice(-40),
      }));
      return prevStack.slice(0, -1);
    });
  }, []);

  const handleSendQuickChat = useCallback((phrase: string) => {
    sfx.playClick();
    setShowQuickChat(false);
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
    setTimeout(() => {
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
    const t = setTimeout(() => {
      setGameState((prev) =>
        prev && prev.chatBubble ? { ...prev, chatBubble: null } : prev
      );
    }, 3800);
    return () => clearTimeout(t);
  }, [gameState?.chatBubble]);

  // Tick & Reset 1s Byo-yomi Step Clock in Firefight Phase
  const clockLimit = gameState?.turnClockSeconds ?? 0;
  const clockActive =
    Boolean(gameState) &&
    gameState?.screen === 'battle' &&
    gameState?.phase === 'firefight' &&
    clockLimit > 0 &&
    !gameState?.shootingModal &&
    !gameState?.meleeModal;
  const clockTurnKey = `${gameState?.turningPoint ?? 0}_${
    gameState?.activeTurnSide ?? ''
  }_${gameState?.selectedOperativeId ?? ''}`;

  useEffect(() => {
    if (!clockActive) return;
    let remaining = clockLimit;
    const initTimer = setTimeout(() => setTurnSecondsLeft(clockLimit), 0);
    const timer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        remaining = clockLimit;
        setTurnSecondsLeft(clockLimit);
        setGameState((prev) => {
          if (
            !prev ||
            prev.screen !== 'battle' ||
            prev.phase !== 'firefight' ||
            !prev.selectedOperativeId ||
            (prev.mode === 'pve' && prev.activeTurnSide !== 'player')
          ) {
            return prev;
          }
          const next = advanceTurnAfterActivation(
            prev,
            prev.selectedOperativeId,
            prev.isCounteractWindow
          );
          return {
            ...next,
            battleLog: [
              ...next.battleLog,
              '⏰ 步时读秒耗尽，当前特工自动待命轮换下一手！',
            ].slice(-40),
          };
        });
      } else {
        setTurnSecondsLeft(remaining);
      }
    }, 1000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(timer);
    };
  }, [clockActive, clockLimit, clockTurnKey]);

  // Record Commander ELO / Puzzle Clear exactly once when entering Game Over
  useEffect(() => {
    if (!gameState || gameState.screen !== 'gameover') {
      return;
    }
    if (recordedGameOverRef.current) return;
    recordedGameOverRef.current = true;

    if (gameState.mode === 'pve' && (gameState.isRankedMatch || gameState.puzzleMeta)) {
      const before = loadCommanderProfile();
      const pVp = getTotalVp(gameState.player);
      const eVp = getTotalVp(gameState.enemy);
      const reason = gameState.gameOverReason;
      const outcome: 'win' | 'loss' | 'draw' =
        reason === 'puzzle_solved' || reason === 'resign_enemy'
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

      const { updated, eloDelta } = recordMatchOutcomeToProfile(
        outcome,
        gameState.aiDifficulty,
        gameState.puzzleMeta?.id
      );
      const nextRank = getRankInfoFromElo(updated.elo);
      setEloDeltaSummary({
        beforeElo: before.elo,
        afterElo: updated.elo,
        delta: eloDelta,
        danLabel: nextRank.danLabel,
        title: nextRank.title,
        badgeIcon: nextRank.badgeIcon,
      });
    }
  }, [gameState]);

  // Sync Online Room PVP State (Push local updates & Poll remote updates)
  useEffect(() => {
    if (!gameState || gameState.mode !== 'online_pvp' || !gameState.roomCode) {
      return;
    }
    const code = gameState.roomCode;

    if (gameState.stateVersion > lastPushedVersionRef.current) {
      lastPushedVersionRef.current = gameState.stateVersion;
      fetch(`/api/rooms/${code}/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameState: {
            ...gameState,
            onlineRole: undefined,
          },
        }),
      }).catch(() => {});
    }

    const pollId = setInterval(async () => {
      try {
        const res = await fetch(`/api/rooms/${code}`);
        const data = await res.json();
        const remote = data?.room?.gameState as GameState | undefined;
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

    return () => clearInterval(pollId);
  }, [gameState]);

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

    const timer = setTimeout(() => {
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
        return executeSingleAiActivation(prev, true);
      });
    }, 760);

    return () => clearTimeout(timer);
  }, [gameState]);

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
      setGameState((prev) =>
        prev && prev.screen === 'battle' ? finalizeBattle(prev) : prev
      );
    } else if (sel && sel.hp <= 0) {
      setGameState((prev) =>
        prev && prev.screen === 'battle'
          ? resolvePostActionLifecycle(prev, sel.uid)
          : prev
      );
    }
  }, [gameState]);

  // Advance tutorial step helper
  const markTutorialStep = (st: GameState, stepDone: number): GameState => {
    if (!st.tutorial?.active) return st;
    if (st.tutorial.completedSteps.includes(stepDone)) return st;
    const completed = [...st.tutorial.completedSteps, stepDone];
    const nextStep = Math.min(4, Math.max(st.tutorial.step, stepDone + 1));
    const finishedAll = completed.length >= 3;
    if (finishedAll) {
      try {
        localStorage.setItem('kt_tutorial_dismissed', '1');
      } catch {
        // ignore
      }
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
        const team =
          prev.activeTurnSide === 'player' ? prev.player : prev.enemy;
        const eligible =
          op.side === prev.activeTurnSide &&
          op.activatedThisTurn &&
          !op.counteractedThisTurn &&
          (op.order === 'engage' || team.roster.id === 'sw_wolf_scouts');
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
    sfx.playClick();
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

  const handleCommitMove = (preview: MovePreview) => {
    if (!preview.valid) return;
    pushUndoSnapshot(gameState);
    sfx.playMove();
    setGameState((prev) => {
      if (!prev || !prev.selectedOperativeId) return prev;
      const op = prev.operatives.find((o) => o.uid === prev.selectedOperativeId);
      if (!op) return prev;

      const mode = prev.actionMode;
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

      let nextState: GameState = markTutorialStep(prev, 1);
      nextState = {
        ...nextState,
        stateVersion: nextState.stateVersion + 1,
        actionMode: mode === 'charge' ? 'fight' : 'idle',
        lastMoveTrace: {
          side: op.side,
          opName: op.template.shortName,
          fromX: op.x,
          fromY: op.y,
          toX: preview.destX,
          toY: preview.destY,
          actionLabel: actionName,
        },
        operatives: nextState.operatives.map((o) =>
          o.uid === op.uid
            ? {
                ...o,
                x: preview.destX,
                y: preview.destY,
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
              }
            : o
        ),
        battleLog: [
          ...nextState.battleLog,
          `🥾【${op.template.shortName}】${actionName} ${preview.totalInches}"${
            preview.onVantage ? ' (登上制高点)' : ''
          }${preview.inStorm ? ' (踏入6"风暴圈)' : ''}。`,
        ],
      };

      nextState = checkTriggersAfterMoveOrDoor(nextState, op.uid);
      return resolvePostActionLifecycle(nextState, op.uid);
    });
  };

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

      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        actionMode: 'idle',
        operatives: prev.operatives.map((o) =>
          o.uid === shooter.uid
            ? {
                ...o,
                ap: o.ap - seq.apCost,
                order: nextOrder,
                orderDeclaredThisActivation: true,
                shootCountThisActivation: o.shootCountThisActivation + 1,
                facing: defender.x >= shooter.x ? 'right' : 'left',
              }
            : o
        ),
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

  const handleRerollAttackDie = (dieId: string) => {
    sfx.playDiceClatter(1);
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
      const updatedDice = seq.attackDice.map((d) =>
        d.id === dieId
          ? {
              ...d,
              value: newVal,
              rerolled: true,
              status: (newVal >= seq.expectedCrit
                ? 'crit'
                : newVal >= seq.expectedHit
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

      // Update piercing_crit_1 expectation if rerolling during 'roll_defense' before defender rolls!
      const hasCritNow = updatedDice.some((d) => d.status === 'crit');
      let nextExpectedDef = seq.expectedDefenseDice;
      let nextPiercing = seq.piercingApplied;
      if (
        seq.stage === 'roll_defense' &&
        hasCritNow &&
        seq.weapon.rules.includes('piercing_crit_1') &&
        seq.piercingApplied === 0 &&
        defender.template.invulnSave === undefined
      ) {
        nextPiercing = 1;
        nextExpectedDef = Math.max(0, 3 - nextPiercing);
      }

      let nextModal: typeof seq = {
        ...seq,
        attackDice: updatedDice,
        attackerRerolled: true,
        expectedDefenseDice: nextExpectedDef,
        piercingApplied: nextPiercing,
        summaryLines: [
          ...seq.summaryLines,
          `🎲 发动【指令重投】：攻击骰重投出 ${newVal} 点！`,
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
    sfx.playDiceClatter(1);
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

      const finalDmg = Math.max(0, seq.totalDamage - seq.drSavedDamage);
      const stunHit = seq.weapon.rules.includes('stun') && seq.finalCritHits > 0;

      let cur: GameState = {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        shootingModal: null,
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
          }！`,
        ],
      };

      cur = applyDamageToOperative(
        cur,
        defender.uid,
        finalDmg,
        attacker.uid,
        stunHit
      ).nextState;

      if (seq.weapon.rules.includes('blast_2')) {
        const splashTargets = cur.operatives.filter(
          (o) =>
            o.hp > 0 &&
            o.side === defender.side &&
            o.uid !== defender.uid &&
            distPoints(o.x, o.y, defender.x, defender.y) <= 2.3
        );
        for (const st of splashTargets) {
          const sDmg = Math.max(2, seq.weapon.dmgNormal);
          cur = applyDamageToOperative(cur, st.uid, sDmg, attacker.uid).nextState;
          cur = {
            ...cur,
            battleLog: [
              ...cur.battleLog,
              `💥「爆破 2"」溅射波及【${st.template.shortName}】(-${sDmg} HP)！`,
            ],
          };
        }
      }

      if (attacker.side === 'player') {
        cur = markTutorialStep(cur, 3);
      }

      return resolvePostActionLifecycle(cur, attacker.uid, seq.resumeAiActorId);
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

      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        actionMode: 'idle',
        operatives: prev.operatives.map((o) =>
          o.uid === attacker.uid
            ? {
                ...o,
                ap: o.ap - 1,
                order: 'engage',
                fightCountThisActivation: o.fightCountThisActivation + 1,
                facing: defender.x >= attacker.x ? 'right' : 'left',
              }
            : o
        ),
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

      if (defDmg > 0) {
        cur = applyDamageToOperative(cur, defender.uid, defDmg, attacker.uid).nextState;
      }
      if (atkDmg > 0) {
        cur = applyDamageToOperative(cur, attacker.uid, atkDmg, defender.uid).nextState;
      }

      if (attacker.side === 'player') {
        cur = markTutorialStep(cur, 3);
      }

      return resolvePostActionLifecycle(cur, attacker.uid, duel.resumeAiActorId);
    });
  };

  const handleActivatePloy = (ploy: PloyCard) => {
    pushUndoSnapshot(gameState);
    sfx.playStormOrBuff();
    setGameState((prev) => {
      if (!prev) return prev;
      const actingEnemySide =
        (prev.mode === 'pvp' && prev.activeTurnSide === 'enemy') ||
        (prev.mode === 'online_pvp' && prev.onlineRole === 'enemy');

      const team = actingEnemySide ? prev.enemy : prev.player;
      if (team.cp < ploy.cpCost || team.activePloys.includes(ploy.id)) return prev;

      const nextTeam = {
        ...team,
        cp: team.cp - ploy.cpCost,
        activePloys: [...team.activePloys, ploy.id],
      };

      let nextOps = prev.operatives;
      const isPlusOneAp = [
        'ploy_bounding_lope',
        'ploy_counter_charge',
        'ploy_wrath_angel',
        'ploy_krump_em',
        'ploy_command_override',
        'ploy_recon_sweep',
      ].includes(ploy.id);

      if (isPlusOneAp && prev.selectedOperativeId) {
        nextOps = nextOps.map((o) =>
          o.uid === prev.selectedOperativeId ? { ...o, ap: o.ap + 1 } : o
        );
      } else if (ploy.id === 'ploy_grandfather_gift' && prev.selectedOperativeId) {
        nextOps = nextOps.map((o) =>
          o.uid === prev.selectedOperativeId
            ? { ...o, hp: Math.min(o.maxHp, o.hp + 4) }
            : o
        );
      } else if (ploy.id === 'ploy_sssshhhh') {
        const dir = actingEnemySide ? 1.8 : -1.8;
        nextOps = nextOps.map((o) =>
          o.side === team.side && o.hp > 0 && o.order === 'conceal'
            ? { ...o, y: Math.max(2, Math.min(28, o.y + dir)) }
            : o
        );
      }

      return {
        ...prev,
        stateVersion: prev.stateVersion + 1,
        player: actingEnemySide ? prev.player : nextTeam,
        enemy: actingEnemySide ? nextTeam : prev.enemy,
        operatives: nextOps,
        battleLog: [
          ...prev.battleLog,
          `🏳️ 发动阵营团策【${ploy.name}】(-${ploy.cpCost} CP)！`,
        ],
      };
    });
  };

  if (!gameState || gameState.screen === 'setup') {
    return (
      <SetupScreen
        onStartBattleState={(st) => {
          lastPushedVersionRef.current = st.stateVersion;
          recordedGameOverRef.current = false;
          setUndoStack([]);
          setUndosRemaining(st.isRankedMatch ? 2 : 99);
          setEloDeltaSummary(null);
          setShowQuickChat(false);
          setShowPuzzleHint(false);
          setMinimizeGameOverModal(false);
          setGameState(st);
        }}
      />
    );
  }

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

  const engagedEnemies = activeOp
    ? getEnemiesInControlRange(activeOp, gameState.operatives)
    : [];

  const rangedWeapons = activeOp
    ? activeOp.template.weapons.filter((w) => w.type === 'ranged')
    : [];

  const hasSilentWeapon = rangedWeapons.some((w) => w.rules.includes('silent'));
  const selectableRangedWeapons =
    activeOp && activeOp.order === 'conceal' && !canChangeOrderNow
      ? rangedWeapons.filter((w) => w.rules.includes('silent'))
      : rangedWeapons;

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

  const maxShoots = activeOp?.template.doubleShootOrFight ? 2 : 1;
  const maxFights = activeOp?.template.doubleShootOrFight ? 2 : 1;

  const canMove =
    canActWithSelected &&
    activeOp!.ap >= 1 &&
    !activeOp!.hasMovedThisActivation &&
    !activeOp!.hasChargedThisTurn &&
    engagedEnemies.length === 0;

  const canShoot =
    canActWithSelected &&
    activeOp!.ap >= 1 &&
    rangedWeapons.length > 0 &&
    (activeOp!.order === 'engage' || hasSilentWeapon || canChangeOrderNow) &&
    activeOp!.shootCountThisActivation < maxShoots &&
    engagedEnemies.length === 0;

  const canCharge =
    canActWithSelected &&
    !gameState.isCounteractWindow &&
    activeOp!.ap >= 1 &&
    !activeOp!.hasMovedThisActivation &&
    !activeOp!.hasDashedThisActivation &&
    !activeOp!.hasChargedThisTurn &&
    (activeOp!.order === 'engage' || canConcealChargeNow || canChangeOrderNow) &&
    engagedEnemies.length === 0;

  const canFight =
    canActWithSelected &&
    activeOp!.ap >= 1 &&
    engagedEnemies.length > 0 &&
    activeOp!.fightCountThisActivation < maxFights;

  const canFallBack =
    canActWithSelected &&
    !gameState.isCounteractWindow &&
    activeOp!.ap >= 2 &&
    engagedEnemies.length > 0 &&
    !activeOp!.hasMovedThisActivation;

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

  const matchAdv = computeMatchAdvantage(gameState);

  return (
    <div className="battle-app-shell">
      {/* TOP BAR */}
      <header className="battle-topbar">
        <div className="topbar-row-1">
          <button
            id="open-mission-intel-btn"
            type="button"
            className="mission-title-btn"
            onClick={() => setShowMissionIntel(true)}
          >
            <span className="eagle-icon">🦅</span>
            <div>
              <div className="mission-name-main">
                {gameState.puzzleMeta
                  ? `🧩 ${gameState.puzzleMeta.title}`
                  : gameState.killzone.name}
                {gameState.roomCode ? ` · 房间[${gameState.roomCode}]` : ''}
              </div>
              <div className="mission-sub-link">
                {gameState.critOp.name} · 地形与任务卡 ▸
              </div>
            </div>
          </button>

          <div className="topbar-right-btns">
            <button
              id="open-ploys-btn"
              type="button"
              className="cream-rivet-btn"
              onClick={() => setShowPloys(true)}
            >
              🏳️ 团策 {currentTeamForHud.cp}
            </button>
            <button
              id="open-codex-battle-btn"
              type="button"
              className="cream-rivet-btn"
              onClick={() => setShowCodex(true)}
            >
              📖 桌面对照
            </button>
            <button
              id="toggle-guided-tutorial-btn"
              type="button"
              className={`cream-rivet-btn subtle ${
                gameState.tutorial?.active ? 'tutorial-on' : ''
              }`}
              onClick={() => {
                sfx.playClick();
                setGameState((p) => {
                  if (!p) return p;
                  const turnOn = !p.tutorial?.active;
                  try {
                    if (turnOn) {
                      window.localStorage.removeItem('kt_tutorial_dismissed');
                    } else {
                      window.localStorage.setItem('kt_tutorial_dismissed', '1');
                    }
                  } catch {
                    // ignore storage errors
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
              title="开启或关闭跟随式蒙版教学会话"
            >
              🎓 引导
            </button>
            <button
              type="button"
              className="cream-rivet-btn subtle"
              onClick={() => {
                sfx.muted = !soundMuted;
                setSoundMuted(sfx.muted);
              }}
              title="音效开关"
            >
              {soundMuted ? '🔇' : '🔊'}
            </button>
            <button
              type="button"
              className="cream-rivet-btn subtle"
              onClick={() => setGameState(null)}
              title="返回对弈大厅重选模式与编队"
            >
              🏛️ 大厅
            </button>
          </div>
        </div>

        {/* Scoreboard Row */}
        <div className="scoreboard-strip">
          <div className="score-team-box player-bg">
            <span className="score-team-name">
              蓝 · {gameState.player.roster.name.split(' · ')[0]}
            </span>
            <strong className="score-vp-num">
              {getTotalVp(gameState.player)}
            </strong>
          </div>

          <div className="score-turn-center">
            <div className="tp-label">
              {gameState.screen === 'gameover'
                ? '🏁 战役已结束'
                : gameState.puzzleMeta
                ? `实战残局闯关 · ${gameState.puzzleMeta.difficultyLabel}`
                : gameState.phase === 'deployment'
                ? '战前准备 · 开局部署'
                : `第 ${gameState.turningPoint} / 4 轮 · ${
                    gameState.phase === 'strategy' ? '战略阶段' : '交火阶段'
                  }`}
            </div>
            <div
              className={`turn-who ${
                gameState.activeTurnSide === 'player' ? 'p-turn' : 'e-turn'
              }`}
            >
              {gameState.screen === 'gameover'
                ? '终局结算完毕'
                : gameState.phase === 'deployment'
                ? (gameState.deployingSide ?? 'player') === 'player'
                  ? '📍 蓝方自由调整站位'
                  : '📍 红方自由调整站位'
                : gameState.phase === 'strategy'
                ? '战前部署团策与风暴'
                : gameState.isCounteractWindow
                ? '⚡ 反制行动窗口 (1AP)'
                : gameState.activeTurnSide === 'player'
                ? '蓝方落子行动'
                : gameState.mode === 'pve'
                ? '敌方 AI 思考落子...'
                : '红方落子行动'}
            </div>
          </div>

          <div className="score-team-box enemy-bg">
            <strong className="score-vp-num">
              {getTotalVp(gameState.enemy)}
            </strong>
            <span className="score-team-name">
              红 · {gameState.enemy.roster.name.split(' · ')[0]}
            </span>
          </div>
        </div>

        {/* Go-Style Live Win-Rate Bar + Chinese-Chess 4-Action Match Strip */}
        <div className="chess-match-strip">
          <div className="winrate-meter-wrap">
            <div className="winrate-labels">
              <span className="wr-blue">🔵 {matchAdv.playerWinPct}%</span>
              <span className="wr-mid">⚖️ 形势判断：{matchAdv.statusLabel}</span>
              <span className="wr-red">{100 - matchAdv.playerWinPct}% 🔴</span>
            </div>
            <div className="winrate-bar-track">
              <div
                className="winrate-bar-blue"
                style={{ width: `${matchAdv.playerWinPct}%` }}
              />
            </div>
          </div>

          <div className="chess-tools-btns">
            {(gameState.turnClockSeconds ?? 0) > 0 &&
              gameState.phase === 'firefight' &&
              gameState.screen === 'battle' && (
                <span
                  className={`byoyomi-clock-pill ${
                    turnSecondsLeft <= 10 ? 'urgent' : ''
                  }`}
                  title="步时读秒棋钟：每次特工行动限时倒计时"
                >
                  ⏱️ 读秒 {turnSecondsLeft}s
                </span>
              )}

            <button
              id="chess-undo-btn"
              type="button"
              className="chess-tool-btn"
              disabled={
                gameState.screen !== 'battle' ||
                gameState.mode === 'online_pvp' ||
                undoStack.length === 0 ||
                (Boolean(gameState.isRankedMatch) && undosRemaining <= 0)
              }
              onClick={handleUndoMove}
              title={
                gameState.mode === 'online_pvp'
                  ? '联机房间约战不可悔棋'
                  : gameState.isRankedMatch
                  ? `排位赛剩余悔棋次数：${undosRemaining} 次`
                  : '撤回上一手落子重新推演'
              }
            >
              ↩️ 悔棋
              {gameState.isRankedMatch ? `(${undosRemaining})` : ''}
            </button>

            <div className="quick-chat-anchor">
              <button
                id="chess-chat-btn"
                type="button"
                className={`chess-tool-btn ${showQuickChat ? 'active' : ''}`}
                disabled={gameState.screen !== 'battle'}
                onClick={() => {
                  sfx.playClick();
                  setShowQuickChat((v) => !v);
                }}
              >
                💬 喊话
              </button>
              {showQuickChat && (
                <div className="quick-chat-popover">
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
            </div>

            {!gameState.puzzleMeta && (
              <button
                id="chess-draw-btn"
                type="button"
                className="chess-tool-btn"
                disabled={gameState.screen !== 'battle'}
                onClick={() => {
                  sfx.playClick();
                  setGameState((p) =>
                    p ? resignOrDrawMatch(p, 'agreed_draw') : p
                  );
                }}
                title="双方握手言和，以协议平局结束本局"
              >
                🤝 议和
              </button>
            )}

            <button
              id="chess-resign-btn"
              type="button"
              className="chess-tool-btn danger"
              disabled={gameState.screen !== 'battle'}
              onClick={() => {
                sfx.playClick();
                setGameState((p) => {
                  if (!p) return p;
                  if (p.puzzleMeta) {
                    return finalizeBattle(p, 'puzzle_failed');
                  }
                  const resignOutcome =
                    p.mode === 'pvp' && p.activeTurnSide === 'enemy'
                      ? 'resign_enemy'
                      : 'resign_player';
                  return resignOrDrawMatch(p, resignOutcome);
                });
              }}
              title="投子认负，提前收官进入结算面板"
            >
              🏳️ 认输
            </button>
          </div>
        </div>

        {/* Objective Status Strip + Tac Op Progress */}
        <div className="objective-status-bar">
          <div className="obj-pills-wrap">
            {gameState.killzone.objectives.map((obj) => {
              const info = getObjectiveControlInfo(
                obj,
                gameState.operatives,
                gameState.critOp.id
              );
              return (
                <div
                  key={obj.id}
                  className={`obj-status-item ${
                    info.controlledBy ? `ctrl-${info.controlledBy}` : ''
                  }`}
                >
                  <span className="obj-badge-letter">{obj.id}</span>
                  <span>
                    蓝{info.playerApl} 红{info.enemyApl}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="obj-right-btns">
            <button
              id="open-wargear-guide-btn"
              type="button"
              className="wargear-mini-bar-btn"
              onClick={() => {
                sfx.playClick();
                setShowWargearGuide(true);
              }}
              title="查看小队携带通用装备（如烟雾手雷）与各角色专属诡雷/特技详细说明"
            >
              🎒 装备：
              {currentTeamForHud.equipment
                .map((eqId) => {
                  const m = getEquipmentRichMeta(eqId);
                  const used = currentTeamForHud.usedEquipmentIds.includes(eqId);
                  return `${m.card.icon}${m.card.name.slice(0, 4)}${
                    used ? '(已用)' : ''
                  }`;
                })
                .join(' · ')}{' '}
              ⓘ
            </button>

            <button
              type="button"
              className="tacop-mini-card-btn"
              onClick={() => setShowMissionIntel(true)}
            >
              🃏 {currentTeamForHud.tacOp.name.slice(0, 4)}{' '}
              {currentTeamForHud.score.tacVp}/6
            </button>
          </div>
        </div>
      </header>

      {/* FLOATING QUICK-CHAT SPEECH BUBBLE */}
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

      {/* ENDGAME PUZZLE GOAL & HINT BANNER */}
      {gameState.puzzleMeta && gameState.screen === 'battle' && (
        <div className="puzzle-goal-banner">
          <div className="pzb-main-row">
            <div className="pzb-goal-text">
              <span className="pzb-badge">🧩 残局目标</span>
              <strong>{gameState.puzzleMeta.goalDesc}</strong>
            </div>
            <div className="strat-btns-right">
              <button
                id="puzzle-hint-btn"
                type="button"
                className="cream-rivet-btn subtle"
                onClick={() => {
                  sfx.playClick();
                  setShowPuzzleHint((v) => !v);
                }}
              >
                💡 {showPuzzleHint ? '收起锦囊' : '破局锦囊'}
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
                    recordedGameOverRef.current = false;
                    setUndoStack([]);
                    setEloDeltaSummary(null);
                    setGameState({ ...fresh, turnClockSeconds: 0 });
                  }
                }}
              >
                ↺ 重新摆盘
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
            🏁 <strong>本场对局已结束：</strong>
            {gameState.gameOverSummary}
          </span>
          <div className="strat-btns-right">
            <button
              type="button"
              className="ploy-cast-btn"
              onClick={() => setMinimizeGameOverModal(false)}
            >
              📊 查看终局战报详情
            </button>
            <button
              type="button"
              className="cream-rivet-btn"
              onClick={() => setGameState(null)}
            >
              🏛️ 返回对弈大厅
            </button>
          </div>
        </div>
      )}

      {/* OPENING DEPLOYMENT PHASE CONTROL STRIP */}
      {gameState.phase === 'deployment' && gameState.screen === 'battle' && (
        <div className="deployment-phase-bar">
          <div className="strat-info-left">
            <strong>
              📍 开局部署与姿态声明（
              {(gameState.deployingSide ?? 'player') === 'player'
                ? '蓝方底线 4" 掩体部署区'
                : '红方底线 4" 掩体部署区'}
              ）
            </strong>
            <span className="strat-hint">
              默认全员【▼隐蔽】贴掩体防首轮黑枪！点选特工后点击高亮区调整站位，或逐人声明开局【▼隐蔽 / ▲进攻】姿态。
            </span>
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
              title="将全体本方特工设为▼隐蔽状态（贴掩体免疫敌军平地远程黑枪）"
            >
              ▼ 全员隐蔽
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
              title="将全体本方特工设为▲进攻状态（开局即可使用全部枪械开火）"
            >
              ▲ 全员进攻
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
              🔄 切换阵型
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
                ? '蓝方部署完毕 → 轮到红方'
                : '确认部署 · 投先攻骰开战 ▸'}
            </button>
          </div>
        </div>
      )}

      {/* STRATEGY PHASE ACTION STRIP (TP 1..4) */}
      {gameState.phase === 'strategy' && gameState.screen === 'battle' && (
        <div className="strategy-phase-bar">
          <div className="strat-info-left">
            <strong>
              🏴 第 {gameState.turningPoint} 轮【战略阶段】
              {gameState.strategyInfo.decided
                ? ` · 先攻骰 蓝(${gameState.strategyInfo.playerRoll}) vs 红(${
                    gameState.strategyInfo.enemyRoll
                  }) → ${
                    gameState.initiativeSide === 'player' ? '蓝方先手' : '红方先手'
                  }`
                : ' · 等待投掷先攻骰...'}
            </strong>
            <span className="strat-hint">
              可发动战略团策({currentTeamForHud.cp}CP)
              {currentTeamForHud.roster.id === 'sw_wolf_scouts'
                ? ' · 狼群侦察兵可免费部署 6" 元素风暴！'
                : ''}
            </span>
          </div>

          <div className="strat-btns-right">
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
                ❄️ {gameState.actionMode === 'strategy_place_storm' ? '点击地图放置风暴...' : '部署6"元素风暴'}
              </button>
            )}

            <button
              type="button"
              className="cream-rivet-btn"
              onClick={() => setShowPloys(true)}
            >
              🏳️ 选战略团策
            </button>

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
              ⚔️ 开始交火阶段 ▸
            </button>
          </div>
        </div>
      )}

      {/* COUNTERACT WINDOW BANNER */}
      {gameState.phase === 'firefight' &&
        gameState.isCounteractWindow &&
        canControlActiveSide && (
          <div className="counteract-banner">
            <span>
              ⚡ <strong>反制行动窗口 (Counteract)：</strong>敌方人数更多，你可任选一名可用特工免费执行 1AP 行动（移动限 2" / 射击 / 近战）！
            </span>
            <button
              id="pass-counteract-btn"
              type="button"
              className="cream-rivet-btn"
              onClick={() =>
                setGameState((p) => (p ? passCounteractWindow(p) : p))
              }
            >
              ⏭️ 跳过反制
            </button>
          </div>
        )}

      {/* AI Action Notification Toast */}
      {gameState.aiBanner && gameState.phase === 'firefight' && (
        <div className="ai-action-toast">{gameState.aiBanner}</div>
      )}

      {/* MAIN 3-COLUMN WORKSPACE */}
      <div className="battle-main-grid">
        {/* DESKTOP LEFT PANEL */}
        <aside className="desktop-side-panel left-roster-panel">
          <div className="side-panel-title">
            🔵 蓝方小队 ({gameState.operatives.filter((o) => o.side === 'player' && o.hp > 0).length}/
            {gameState.player.roster.operatives.length})
          </div>
          <div className="roster-unit-list">
            {gameState.operatives
              .filter((o) => o.side === 'player')
              .map((op) => {
                const dead = op.hp <= 0;
                const selected = op.uid === gameState.selectedOperativeId;
                const wgTags = getOperativeWargearTags(op.template);
                const canQuickFlipOrder =
                  !dead &&
                  ((gameState.phase === 'deployment' &&
                    (gameState.deployingSide ?? 'player') === 'player') ||
                    (gameState.phase === 'firefight' &&
                      selected &&
                      canChangeOrderNow));
                return (
                  <div
                    key={op.uid}
                    className={`roster-unit-row ${selected ? 'selected' : ''} ${
                      dead ? 'dead' : op.activatedThisTurn && !op.isCounteracting ? 'done' : ''
                    }`}
                    onClick={() => !dead && handleSelectOperative(op.uid)}
                  >
                    <img
                      src={getOperativeDataUrl(op.template, true)}
                      alt={op.template.shortName}
                      className="kt-pixel-img mini-unit-avatar"
                    />
                    <div className="unit-row-info">
                      <div className="unit-row-top">
                        <strong>{op.template.shortName}</strong>
                        <span
                          className={`unit-order-mini ${
                            canQuickFlipOrder ? 'clickable' : ''
                          } ${op.order === 'engage' ? 'eng' : 'con'}`}
                          onClick={(e) => {
                            if (!canQuickFlipOrder) return;
                            e.stopPropagation();
                            handleDeclareOrder(
                              op.uid,
                              op.order === 'engage' ? 'conceal' : 'engage'
                            );
                          }}
                          title={
                            canQuickFlipOrder
                              ? '点击切换【▼隐蔽 / ▲进攻】姿态'
                              : undefined
                          }
                        >
                          {dead
                            ? '💀阵亡'
                            : op.isCounteracting
                            ? '⚡反制中'
                            : op.activatedThisTurn
                            ? '✓已完毕'
                            : op.order === 'engage'
                            ? '▲进攻'
                            : '▼隐蔽'}
                        </span>
                      </div>
                      <div className="unit-row-sub">
                        HP {op.hp}/{op.maxHp} · AP {op.ap}/{op.maxAp} · 移{op.template.move}"
                      </div>
                      {wgTags[0] && (
                        <div className="unit-row-wg-tag">{wgTags[0]}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="unit-card-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setGameState((p) =>
                          p ? { ...p, inspectOperativeId: op.uid } : p
                        );
                      }}
                      title="查看武器与专属装备说明"
                    >
                      📋
                    </button>
                  </div>
                );
              })}
          </div>

          <div className="side-panel-title" style={{ marginTop: 10 }}>
            🔴 红方小队 ({gameState.operatives.filter((o) => o.side === 'enemy' && o.hp > 0).length}/
            {gameState.enemy.roster.operatives.length})
          </div>
          <div className="roster-unit-list">
            {gameState.operatives
              .filter((o) => o.side === 'enemy')
              .map((op) => {
                const dead = op.hp <= 0;
                const selected = op.uid === gameState.selectedOperativeId;
                const wgTags = getOperativeWargearTags(op.template);
                return (
                  <div
                    key={op.uid}
                    className={`roster-unit-row enemy ${selected ? 'selected' : ''} ${
                      dead ? 'dead' : op.activatedThisTurn && !op.isCounteracting ? 'done' : ''
                    }`}
                    onClick={() => !dead && handleSelectOperative(op.uid)}
                  >
                    <img
                      src={getOperativeDataUrl(op.template, true)}
                      alt={op.template.shortName}
                      className="kt-pixel-img mini-unit-avatar"
                    />
                    <div className="unit-row-info">
                      <div className="unit-row-top">
                        <strong>{op.template.shortName}</strong>
                        <span>
                          {dead
                            ? '💀已歼灭'
                            : op.activatedThisTurn
                            ? '✓已完毕'
                            : op.order === 'engage'
                            ? '▲交战'
                            : '▼隐蔽'}
                        </span>
                      </div>
                      <div className="unit-row-sub">
                        HP {op.hp}/{op.maxHp} · 护甲 {op.template.save}+
                        {wgTags[0] ? ` · ${wgTags[0]}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="unit-card-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setGameState((p) =>
                          p ? { ...p, inspectOperativeId: op.uid } : p
                        );
                      }}
                      title="查看数据卡"
                    >
                      📋
                    </button>
                  </div>
                );
              })}
          </div>
        </aside>

        {/* CENTER BATTLEFIELD CANVAS */}
        <main className="battle-center-stage">
          <BattlefieldCanvas
            state={gameState}
            canControlActiveSide={canControlActiveSide}
            onSelectOperative={handleSelectOperative}
            onInspectOperative={(uid) =>
              setGameState((p) => (p ? { ...p, inspectOperativeId: uid } : p))
            }
            onCommitMove={handleCommitMove}
            onSelectShootTarget={handleSelectShootTarget}
            onSelectFightTarget={handleSelectFightTarget}
            onRepositionDeploymentAt={(x, y) => {
              if (!activeOp) return;
              sfx.playMove();
              setGameState((prev) =>
                prev
                  ? repositionDeploymentOperative(prev, activeOp.uid, x, y)
                  : prev
              );
            }}
            onCommitUniqueActionAt={(x, y, targetUid) => {
              if (!activeOp || !gameState.selectedUniqueActionId) return;
              pushUndoSnapshot(gameState);
              sfx.playStormOrBuff();
              setGameState((prev) => {
                if (!prev || !prev.selectedUniqueActionId) return prev;
                const next = markTutorialStep(
                  performUniqueActionImmediate(
                    prev,
                    activeOp.uid,
                    prev.selectedUniqueActionId,
                    x,
                    y,
                    targetUid
                  ),
                  2
                );
                return resolvePostActionLifecycle(next, activeOp.uid);
              });
            }}
            onCommitEquipmentAt={(x, y) => {
              if (!activeOp) return;
              pushUndoSnapshot(gameState);
              sfx.playExplosion();
              const eqMap: Record<string, EquipmentId> = {
                throw_smoke: 'eq_smoke_grenade',
                throw_eq_frag: 'eq_frag_pack',
                place_eq_barricade: 'eq_barricade',
              };
              const eqId = eqMap[gameState.actionMode];
              if (!eqId) return;
              setGameState((prev) => {
                if (!prev) return prev;
                const next = markTutorialStep(
                  performEquipmentAction(prev, activeOp.uid, eqId, x, y),
                  2
                );
                return resolvePostActionLifecycle(next, activeOp.uid);
              });
            }}
            onCommitStrategyStormAt={(x, y) => {
              sfx.playStormOrBuff();
              const stormOwner: TeamSide =
                gameState.mode === 'online_pvp' && gameState.onlineRole === 'enemy'
                  ? 'enemy'
                  : 'player';
              setGameState((prev) => {
                if (!prev) return prev;
                const existing = prev.zoneTokens.find(
                  (z) => z.type === 'storm' && z.owner === stormOwner
                );
                const nextZones = existing
                  ? prev.zoneTokens.map((z) =>
                      z.id === existing.id ? { ...z, x, y } : z
                    )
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
            }}
          />
        </main>

        {/* DESKTOP RIGHT PANEL */}
        <aside className="desktop-side-panel right-intel-panel">
          {gameState.coachMode && (
            <div className="coach-live-box">
              <div className="side-panel-title">🎓 桌面过渡实时教练</div>
              <p className="coach-tip-text">
                {gameState.phase === 'deployment' &&
                  '📍 桌面开局【部署阶段】：双方在各自底线 4" 部署区内自由摆放棋子并决定每名特工开局是▼隐蔽推进还是▲交战架枪！'}
                {gameState.phase === 'strategy' &&
                  '🏴 桌面每轮先进行【战略阶段】：投先攻骰、获 CP、释放战略团策或部署狼群元素风暴，再进入交替激活的交火阶段。'}
                {gameState.phase === 'firefight' &&
                  gameState.actionMode === 'move' &&
                  '📏 无网格自由走位：在圆环内任意移动鼠标，虚线卷尺实时显示英寸距离、掩体保护与未来可射击视线！'}
                {gameState.phase === 'firefight' &&
                  gameState.actionMode === 'fall_back' &&
                  '🏃 战术撤退 (2AP)：脱离敌军 1" 控制圈重获射击自由，让队友得以集火该敌军！'}
                {gameState.phase === 'firefight' &&
                  gameState.actionMode === 'charge' &&
                  '⚔️ 冲锋规则：可直接点击射程内敌军自动贴底盘！普通单位须为▲交战才能冲锋（野狼在6"风暴内或兽人可▼隐蔽冲锋！）。'}
                {gameState.phase === 'firefight' &&
                  gameState.actionMode === 'shoot' &&
                  '🔫 瞄准规则：绿圈为合法目标；若目标显示🔒【隐蔽+轻掩体】，尝试爬上▲制高点或冲锋破隐！'}
                {gameState.phase === 'firefight' &&
                  (gameState.actionMode === 'unique_action' ||
                    gameState.actionMode === 'throw_smoke' ||
                    gameState.actionMode === 'throw_eq_frag' ||
                    gameState.actionMode === 'place_eq_barricade') &&
                  '🎯 装备与专长瞄准中：地图青色虚线圈为最大施放距离，点击落点即可投掷烟雾/手雷或埋设诡雷！'}
                {gameState.phase === 'firefight' &&
                  gameState.actionMode === 'dash' &&
                  '💨 冲刺微调 (3" · 1AP)：可在常规移动前后额外微调 3" 抢入掩体或目标点，但不可进入敌军 1" 控制圈。'}
                {gameState.phase === 'firefight' &&
                  gameState.actionMode === 'idle' &&
                  '💡 提示：点击【⚙️ 交互】可查看并释放角色专属诡雷/特技或小队烟雾雷；点击顶部【🎒 装备】查看全队道具详情。'}
              </p>
            </div>
          )}

          <div className="side-panel-card-summary wargear-side-box">
            <div className="side-panel-head-flex">
              <span className="side-panel-title" style={{ marginBottom: 0 }}>
                🎒 小队装备与诡雷速览
              </span>
              <button
                type="button"
                className="wg-inline-link-btn"
                onClick={() => setShowWargearGuide(true)}
              >
                详细说明 ▸
              </button>
            </div>
            <div className="wg-side-list">
              {currentTeamForHud.equipment.map((eqId) => {
                const m = getEquipmentRichMeta(eqId);
                const used = currentTeamForHud.usedEquipmentIds.includes(eqId);
                return (
                  <div key={eqId} className="wg-side-row">
                    <div className="wg-side-row-top">
                      <strong>
                        {m.card.icon} {m.card.name}
                      </strong>
                      <span
                        className={`wg-mini-state ${
                          !m.isActive ? 'pas' : used ? 'used' : 'ok'
                        }`}
                      >
                        {!m.isActive ? '常驻' : used ? '已用' : '可用1次'}
                      </span>
                    </div>
                    <div className="wg-side-row-desc">{m.shortSpec}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="side-panel-card-summary">
            <div className="side-panel-title">🃏 本局计分面板 (满分 21VP)</div>
            <div className="mini-vp-bars">
              <div>
                🚩 主任务 ({gameState.critOp.name.split(' · ')[0]})：
                {currentTeamForHud.score.critVp} / 6 VP
              </div>
              <div>
                🃏 战术卡 ({currentTeamForHud.tacOp.name})：
                {currentTeamForHud.score.tacVp} / 6 VP
              </div>
              <div>
                💀 歼灭分 (Kill Op)：{currentTeamForHud.score.killVp} / 6 VP
              </div>
            </div>
          </div>

          <div className="battle-log-panel">
            <div className="side-panel-title">📜 战况记录 · BATTLE LOG</div>
            <div className="battle-log-scroll">
              {[...gameState.battleLog].reverse().map((entry, idx) => (
                <div key={idx} className="log-item">
                  {entry}
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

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

      {/* DETAILED WARGEAR & SPECIALIST INTERACT TRAY */}
      {activeOp &&
        gameState.phase === 'firefight' &&
        showInteractTray &&
        canActWithSelected && (
          <div className="contextual-subtray interact-tray">
            <div className="interact-tray-header">
              <span className="subtray-label">
                ⚙️ 【{activeOp.template.shortName}】可用专属装备 · 小队共享道具与战术动作：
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
                  🎒 全部装备与诡雷图鉴 ▸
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

            <div className="interact-cards-grid">
              {/* 1. Operative Specialist Unique Actions FIRST (e.g. Trapmaster Haywire Mine, Skjald Storm, Fangbearer Heal) */}
              {activeOp.template.uniqueActions.map((ua) => {
                const um = getUniqueActionRichMeta(ua);
                const usedTurn = activeOp.usedOnceTurnActions.includes(ua.id);
                const usedBattle = activeOp.usedOnceBattleActions.includes(ua.id);
                const disabled =
                  activeOp.ap < ua.apCost || usedTurn || usedBattle;
                return (
                  <button
                    key={ua.id}
                    id={`interact-ua-${ua.id}`}
                    type="button"
                    className="wargear-tray-card specialist"
                    disabled={disabled}
                    onClick={() => {
                      setShowInteractTray(false);
                      if (ua.effectType === 'squig_boom') {
                        pushUndoSnapshot(gameState);
                        sfx.playExplosion();
                        setGameState((p) =>
                          p
                            ? resolvePostActionLifecycle(
                                performUniqueActionImmediate(
                                  p,
                                  activeOp.uid,
                                  ua.id,
                                  activeOp.x,
                                  activeOp.y
                                ),
                                activeOp.uid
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
                    }}
                  >
                    <div className="wtc-top">
                      <span className="wtc-title">
                        {um.icon} {ua.name}
                      </span>
                      <span className="wtc-badge spec">
                        角色专属 · {ua.apCost}AP ·{' '}
                        {usedBattle
                          ? '已用完'
                          : usedTurn
                          ? '本轮已用'
                          : um.limitLabel}
                      </span>
                    </div>
                    <div className="wtc-meta">{um.rangeLabel}</div>
                    <div className="wtc-desc">{ua.description}</div>
                  </button>
                );
              })}

              {/* 2. Team Shared Universal Equipment Active Items (Smoke Grenade / Frag / Barricade / Med-Stimms) */}
              {!activeOp.template.isBeastOrDrone &&
                currentTeamForHud.equipment.map((eqId) => {
                  const em = getEquipmentRichMeta(eqId);
                  if (!em.isActive) return null;
                  const isUsed =
                    currentTeamForHud.usedEquipmentIds.includes(eqId);
                  return (
                    <button
                      key={eqId}
                      id={`interact-eq-${eqId}`}
                      type="button"
                      className="wargear-tray-card equipment"
                      disabled={activeOp.ap < 1 || isUsed}
                      onClick={() => {
                        setShowInteractTray(false);
                        if (eqId === 'eq_med_stimms') {
                          pushUndoSnapshot(gameState);
                          sfx.playStormOrBuff();
                          setGameState((p) =>
                            p
                              ? resolvePostActionLifecycle(
                                  performEquipmentAction(
                                    p,
                                    activeOp.uid,
                                    'eq_med_stimms',
                                    activeOp.x,
                                    activeOp.y
                                  ),
                                  activeOp.uid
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
                      }}
                    >
                      <div className="wtc-top">
                        <span className="wtc-title">
                          {em.card.icon} {em.card.name}
                        </span>
                        <span className="wtc-badge eq">
                          小队共享装备 · 1AP · {isUsed ? '已耗尽' : '限1次'}
                        </span>
                      </div>
                      <div className="wtc-meta">{em.shortSpec}</div>
                      <div className="wtc-desc">{em.card.summary}</div>
                    </button>
                  );
                })}

              {/* 3. Objective Mission Action */}
              {nearbyControllableObj && !activeOp.template.isBeastOrDrone && (
                <button
                  type="button"
                  className="wargear-tray-card mission"
                  disabled={activeOp.ap < 1}
                  onClick={() => {
                    pushUndoSnapshot(gameState);
                    sfx.playStormOrBuff();
                    setShowInteractTray(false);
                    setGameState((p) =>
                      p
                        ? resolvePostActionLifecycle(
                            performObjectiveMissionAction(
                              p,
                              activeOp.uid,
                              nearbyControllableObj.id
                            ),
                            activeOp.uid
                          )
                        : p
                    );
                  }}
                >
                  <div className="wtc-top">
                    <span className="wtc-title">
                      📡 点 {nearbyControllableObj.id}：{gameState.critOp.missionActionName}
                    </span>
                    <span className="wtc-badge obj">主任务交互 · 1AP</span>
                  </div>
                  <div className="wtc-desc">{gameState.critOp.shortRule}</div>
                </button>
              )}

              {/* 4. Gallowdark Hatchway Open/Close */}
              {nearbyDoor && (
                <button
                  type="button"
                  className="wargear-tray-card mission"
                  disabled={activeOp.ap < 1}
                  onClick={() => {
                    pushUndoSnapshot(gameState);
                    sfx.playClick();
                    setShowInteractTray(false);
                    setGameState((p) =>
                      p
                        ? resolvePostActionLifecycle(
                            toggleHatchwayDoor(p, activeOp.uid, nearbyDoor.id),
                            activeOp.uid
                          )
                        : p
                    );
                  }}
                >
                  <div className="wtc-top">
                    <span className="wtc-title">
                      🚪 {nearbyDoor.isOpen ? '关闭' : '打开'}【{nearbyDoor.name}】
                    </span>
                    <span className="wtc-badge obj">舱门机关 · 1AP</span>
                  </div>
                  <div className="wtc-desc">
                    开门打通射击视线与冲锋走廊；关门阻断敌军火力与移动路线。
                  </div>
                </button>
              )}

              {/* 5. 3" Dash */}
              {!gameState.isCounteractWindow && (
                <button
                  type="button"
                  className="wargear-tray-card basic"
                  disabled={
                    activeOp.ap < 1 ||
                    activeOp.hasDashedThisActivation ||
                    activeOp.hasChargedThisTurn ||
                    engagedEnemies.length > 0
                  }
                  onClick={() => {
                    setShowInteractTray(false);
                    setGameState((p) => (p ? { ...p, actionMode: 'dash' } : p));
                  }}
                >
                  <div className="wtc-top">
                    <span className="wtc-title">💨 冲刺 Dash</span>
                    <span className="wtc-badge">机动微调 · 1AP</span>
                  </div>
                  <div className="wtc-desc">
                    额外微调移动最多 3"（可与常规移动组合推进，或让重武器手移动后仍能开火）。
                  </div>
                </button>
              )}

              {/* 6. 2AP Fall Back when engaged in melee */}
              {engagedEnemies.length > 0 && (
                <button
                  type="button"
                  className="wargear-tray-card mission"
                  disabled={!canFallBack}
                  onClick={() => {
                    setShowInteractTray(false);
                    setGameState((p) =>
                      p ? { ...p, actionMode: 'fall_back' } : p
                    );
                  }}
                >
                  <div className="wtc-top">
                    <span className="wtc-title">🏃 战术撤退 Fall Back</span>
                    <span className="wtc-badge obj">脱离近战 · 2AP</span>
                  </div>
                  <div className="wtc-desc">
                    撤出敌军 1" 控制圈脱离肉搏，使友军重获对该敌军的远程射击资格！
                  </div>
                </button>
              )}

              {/* 7. 1AP Guard Overwatch */}
              {!gameState.isCounteractWindow &&
                rangedWeapons.length > 0 &&
                engagedEnemies.length === 0 && (
                  <button
                    type="button"
                    className="wargear-tray-card basic"
                    disabled={activeOp.ap < 1 || activeOp.onGuard}
                    onClick={() => {
                      pushUndoSnapshot(gameState);
                      sfx.playClick();
                      setShowInteractTray(false);
                      setGameState((p) =>
                        p
                          ? {
                              ...p,
                              stateVersion: p.stateVersion + 1,
                              operatives: p.operatives.map((o) =>
                                o.uid === activeOp.uid
                                  ? {
                                      ...o,
                                      ap: o.ap - 1,
                                      order: 'engage',
                                      onGuard: true,
                                    }
                                  : o
                              ),
                              battleLog: [
                                ...p.battleLog,
                                `👁️【${activeOp.template.shortName}】进入【警戒架枪 Guard】状态，随时反应射击暴露移动的敌军！`,
                              ],
                            }
                          : p
                      );
                    }}
                  >
                    <div className="wtc-top">
                      <span className="wtc-title">👁️ 警戒架枪 Guard</span>
                      <span className="wtc-badge">反应射击 · 1AP</span>
                    </div>
                    <div className="wtc-desc">
                      转为▲交战架枪待命：敌方特工在 12" 视线内暴露移动时自动触发一次反应射击！
                    </div>
                  </button>
                )}
            </div>
          </div>
        )}

      {/* START-OF-ACTIVATION ORDER DECLARATION BAR (KT3E CONCEAL vs ENGAGE) */}
      {activeOp &&
        gameState.phase === 'firefight' &&
        canChangeOrderNow &&
        !activeOp.orderDeclaredThisActivation && (
          <div id="activation-order-declare-bar" className="order-declare-bar">
            <div className="order-declare-prompt">
              <span className="order-declare-badge">🛡️ 激活姿态声明</span>
              <span>
                <strong>【{activeOp.template.shortName}】</strong>准备行动 —— 请声明本轮采取
                <strong> ▼隐蔽 </strong>还是<strong> ▲进攻 </strong>
                （消耗行动点后本轮锁定）：
              </span>
            </div>

            <div className="order-declare-btns">
              <button
                id="declare-conceal-btn"
                type="button"
                className={`declare-order-btn conceal ${
                  activeOp.order === 'conceal' ? 'active' : ''
                }`}
                onClick={() => handleDeclareOrder(activeOp.uid, 'conceal')}
              >
                <span className="dob-main">
                  {activeOp.order === 'conceal' ? '✓ ' : ''}▼ 隐蔽潜行 (Conceal)
                </span>
                <span className="dob-sub">
                  贴掩体免疫平地远程射击
                  {canConcealChargeNow ? ' · 可直接隐蔽冲锋！' : ''}
                </span>
              </button>

              <button
                id="declare-engage-btn"
                type="button"
                className={`declare-order-btn engage ${
                  activeOp.order === 'engage' ? 'active' : ''
                }`}
                onClick={() => handleDeclareOrder(activeOp.uid, 'engage')}
              >
                <span className="dob-main">
                  {activeOp.order === 'engage' ? '✓ ' : ''}▲ 进攻交战 (Engage)
                </span>
                <span className="dob-sub">
                  解锁全部远程枪械开火 & 常规冲锋肉搏
                </span>
              </button>
            </div>
          </div>
        )}

      {/* BOTTOM TACTICAL COMMAND DECK */}
      <footer className="battle-bottom-deck">
        <div className="selected-unit-bar">
          <button
            type="button"
            className="cream-rivet-btn squad-btn"
            onClick={() => setShowSquadDrawer((v) => !v)}
          >
            小队 {aliveMySquadCount}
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
                  src={getOperativeDataUrl(activeOp.template, true)}
                  alt={activeOp.template.shortName}
                  className="kt-pixel-img hud-avatar-img"
                />
                <div className="hud-unit-names">
                  <div className="hud-unit-title">
                    {activeOp.template.shortName}{' '}
                    <span className="info-hint">ⓘ</span>
                  </div>
                  <div className="hud-unit-sub">
                    移 {activeOp.template.move}" · 甲 {activeOp.template.save}+
                    {gameState.phase === 'deployment'
                      ? ` · 坐标(${activeOp.x.toFixed(1)}", ${activeOp.y.toFixed(1)}")`
                      : ''}
                  </div>
                </div>
              </button>

              <div className="hud-hp-ap-block">
                <div className="hud-hp-pill">
                  HP {activeOp.hp}/{activeOp.maxHp}
                </div>
                <div className="hud-ap-row">
                  <span>
                    行动点 {activeOp.ap}/{activeOp.maxAp}
                  </span>
                  <span className="hud-ap-dots">
                    {Array.from({ length: activeOp.maxAp }).map((_, i) => (
                      <i
                        key={i}
                        className={`ap-dot ${i < activeOp.ap ? 'on' : ''}`}
                      />
                    ))}
                  </span>
                </div>
              </div>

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
                    ? '点击声明该特工处于【▼隐蔽】或【▲进攻】状态'
                    : '桌面规则：已消耗行动点，本轮激活内姿态已锁定'
                }
              >
                {gameState.phase === 'firefight' &&
                canActWithSelected &&
                !canChangeOrderNow
                  ? '🔒 '
                  : ''}
                {activeOp.order === 'engage' ? '▲ 进攻' : '▼ 隐蔽'}
              </button>
            </>
          ) : (
            <div className="no-unit-prompt">
              {gameState.phase === 'deployment'
                ? '请点击本方特工并在底线 4" 部署区内摆放位置'
                : gameState.phase === 'strategy'
                ? '请点击上方【⚔️ 开始交火阶段】展开行动'
                : '请点击战场上未激活的我方特工'}
            </div>
          )}
        </div>

        {showSquadDrawer && (
          <div className="mobile-squad-strip">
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
                    src={getOperativeDataUrl(op.template, true)}
                    alt={op.template.shortName}
                    className="kt-pixel-img"
                  />
                  <span>{op.template.shortName}</span>
                </button>
              ))}
          </div>
        )}

        <div className="command-6-grid">
          <button
            id="cmd-move-btn"
            type="button"
            className={`cmd-card-btn yellow ${
              gameState.actionMode === 'move' ? 'selected-cmd' : ''
            }`}
            disabled={!canMove}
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
            id="cmd-shoot-btn"
            type="button"
            className={`cmd-card-btn cyan ${
              gameState.actionMode === 'shoot' ? 'selected-cmd' : ''
            }`}
            disabled={!canShoot}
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
                        `🛡️ 激活声明：【${activeOp.template.shortName}】切换为【▲ 进攻状态】准备开火！`,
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
                        `🛡️ 激活声明：【${activeOp.template.shortName}】高呼战吼切为【▲ 进攻状态】发起冲锋！`,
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
              gameState.actionMode === 'dash' ||
              gameState.actionMode === 'fall_back' ||
              gameState.actionMode === 'unique_action' ||
              gameState.actionMode === 'throw_smoke' ||
              gameState.actionMode === 'throw_eq_frag' ||
              gameState.actionMode === 'place_eq_barricade'
                ? 'selected-cmd'
                : ''
            }`}
            disabled={!canActWithSelected || (activeOp?.ap ?? 0) < 1}
            onClick={() => {
              sfx.playClick();
              setShowInteractTray((v) => !v);
            }}
          >
            <span className="cmd-icon">⚙️</span>
            <span className="cmd-title">交互</span>
            <span className="cmd-sub">
              {(() => {
                if (!activeOp) return '专长 · 装备 · 夺点';
                const readyUa = activeOp.template.uniqueActions.find(
                  (u) =>
                    !activeOp.usedOnceBattleActions.includes(u.id) &&
                    !activeOp.usedOnceTurnActions.includes(u.id)
                );
                if (readyUa) {
                  return `⚡${readyUa.name.slice(0, 5)} · 装备`;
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
                    return `${m.card.icon}${m.card.name.slice(0, 4)} · 动作`;
                  }
                }
                return '冲刺 · 警戒 · 夺点';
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
              if (activeOp) {
                setGameState((p) => {
                  if (!p) return p;
                  return advanceTurnAfterActivation(
                    p,
                    activeOp.uid,
                    p.isCounteractWindow
                  );
                });
              }
            }}
          >
            <span className="cmd-icon">✔</span>
            <span className="cmd-title">
              {gameState.isCounteractWindow ? '结束反制' : '结束行动'}
            </span>
            <span className="cmd-sub">轮换下一特工</span>
          </button>
        </div>
      </footer>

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

      {gameState.shootingModal && (
        <ShootingModal
          state={gameState}
          seq={gameState.shootingModal}
          onCancelTargetPreview={handleCancelShootPreview}
          onConfirmLockTarget={handleConfirmLockShoot}
          onRollAttackDice={handleRollAttackDice}
          onRollDefenseDice={handleRollDefenseDice}
          onCommandRerollAttackDie={handleRerollAttackDie}
          onCommandRerollDefenseDie={handleRerollDefenseDie}
          onApplyFinalDamage={handleConfirmShooting}
        />
      )}

      {gameState.meleeModal && (
        <MeleeModal
          state={gameState}
          duel={gameState.meleeModal}
          onCancelMeleePreview={handleCancelMeleePreview}
          onConfirmLockMelee={handleConfirmLockMelee}
          onRollMeleeAttacker={handleRollMeleeAttacker}
          onRollMeleeDefender={handleRollMeleeDefender}
          onPlayerChooseMeleeDie={handlePlayerChooseMeleeDie}
          onAutoFinishMelee={handleAutoFinishMelee}
          onCloseFinishedMelee={handleCloseFinishedMelee}
        />
      )}

      {showPloys && (
        <PloysModal
          state={gameState}
          onActivatePloy={handleActivatePloy}
          onSelectSubOption={(subId) =>
            setGameState((p) => {
              if (!p) return p;
              const isEnemySide =
                (p.mode === 'pvp' && p.activeTurnSide === 'enemy') ||
                (p.mode === 'online_pvp' && p.onlineRole === 'enemy');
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
            })
          }
          onClose={() => setShowPloys(false)}
        />
      )}

      {showMissionIntel && (
        <MissionIntelModal
          state={gameState}
          onRevealTacOp={() =>
            setGameState((p) =>
              p
                ? {
                    ...p,
                    stateVersion: p.stateVersion + 1,
                    player: { ...p.player, tacOpRevealed: true },
                    battleLog: [
                      ...p.battleLog,
                      `🃏 我方公开亮明战术暗牌：【${p.player.tacOp.name}】！`,
                    ],
                  }
                : p
            )
          }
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

      {showCodex && <CodexModal onClose={() => setShowCodex(false)} />}

      {/* GAME OVER VICTORY SUMMARY MODAL WITH EXPLICIT END-REASON & ELO SETTLEMENT */}
      {gameState.screen === 'gameover' && !minimizeGameOverModal && (
        <div className="kt-modal-backdrop">
          <div
            className="kt-parchment-modal"
            role="dialog"
            aria-label="战役终局战报"
          >
            <div className="kt-winged-skull">🪽 💀 🪽</div>
            <div className="kt-crimson-banner" style={{ paddingRight: 14 }}>
              <span className="kt-rivet-dot" />
              <span>🏆 对弈收官结算说明 · BATTLE REPORT</span>
              <span className="kt-rivet-dot" />
            </div>

            <div className="gameover-reason-banner">
              <div className="gameover-reason-tag">
                {gameState.gameOverReason === 'puzzle_solved'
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
              {gameState.gameOverReason === 'puzzle_solved' ||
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
              🎓 <strong>对弈收官规则说明：</strong>标准对局在<strong>完成第 4 转折点</strong>、<strong>任意一方全员阵亡</strong>或<strong>主动议和/认输</strong>时收官；排位对弈与残局闯关会自动记录至指挥官棋力档案！
            </div>

            <div className="stage-btn-pair">
              <button
                id="gameover-inspect-board-btn"
                type="button"
                className="cream-rivet-btn cancel-half-btn"
                onClick={() => setMinimizeGameOverModal(true)}
              >
                🗺️ 复盘终局棋盘
              </button>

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
                      recordedGameOverRef.current = false;
                      setUndoStack([]);
                      setEloDeltaSummary(null);
                      setMinimizeGameOverModal(false);
                      setGameState({ ...fresh, turnClockSeconds: 0 });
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
              try {
                window.localStorage.setItem('kt_tutorial_dismissed', '1');
              } catch {
                // ignore storage errors
              }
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
              try {
                window.localStorage.setItem('kt_tutorial_dismissed', '1');
              } catch {
                // ignore storage errors
              }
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
  );
}

export default App;
