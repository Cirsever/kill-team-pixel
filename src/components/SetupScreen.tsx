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
  PrimaryOpChoice,
  RosterDefinition,
  TacOpCard,
  TeamSide,
} from '../types/game';
import { ALL_ROSTERS, FACTION_GROUPS, ROSTER_PLAGUE_MARINES, ROSTER_WOLF_SCOUTS } from '../data/factions';
import {
  EQUIPMENT_CARDS,
  getEquipmentRichMeta,
  getOperativeWargearTags,
} from '../data/equipment';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import { createInitialGameState } from '../engine/gameLogic';
import { sfx } from '../engine/sfx';
import {
  getFactionEmblemDataUrl,
  getFactionHeroDataUrl,
  getOperativeDataUrl,
} from '../renderer/pixelSprites';
import { OperativeDetailModal } from './OperativeDetailModal';
import { CodexModal } from './CardsAndCodexModal';

interface SetupScreenProps {
  onStartBattleState: (initialState: GameState) => void;
}

export const SetupScreen: React.FC<SetupScreenProps> = ({ onStartBattleState }) => {
  const [mode, setMode] = useState<GameMode>('pve');
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>('veteran');
  const [coachMode, setCoachMode] = useState<boolean>(true);
  const [soundMuted, setSoundMuted] = useState<boolean>(sfx.muted);

  const [selectedFactionId, setSelectedFactionId] = useState<FactionGroup['id']>('space_wolves');
  const [selectedRosterId, setSelectedRosterId] = useState<RosterDefinition['id']>('sw_wolf_scouts');
  const [enemyRosterId, setEnemyRosterId] = useState<RosterDefinition['id']>('pm_bubonic');

  const [killzoneId, setKillzoneId] = useState<KillzoneMap['id']>('volkus');
  const [critOpId, setCritOpId] = useState<CritOpCard['id']>('transmission');
  const [selectedTacOpId, setSelectedTacOpId] = useState<TacOpCard['id']>('stalk_target');
  const [enemyTacOpId, setEnemyTacOpId] = useState<TacOpCard['id']>('central_control');
  const [primaryOp, setPrimaryOp] = useState<PrimaryOpChoice>('crit');
  const [enemyPrimaryOp, setEnemyPrimaryOp] = useState<PrimaryOpChoice>('crit');

  const [playerEquipment, setPlayerEquipment] = useState<EquipmentId[]>([
    'eq_smoke_grenade',
    'eq_purity_talisman',
  ]);

  // Online Room PVP state
  const [roomHostCode, setRoomHostCode] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [roomStatusMsg, setRoomStatusMsg] = useState<string | null>(null);

  const [mobileTab, setMobileTab] = useState<'faction' | 'mission'>('faction');
  const [inspectTemplate, setInspectTemplate] = useState<OperativeTemplate | null>(null);
  const [showCodex, setShowCodex] = useState(false);

  const playerRoster = useMemo(
    () => ALL_ROSTERS.find((r) => r.id === selectedRosterId) || ALL_ROSTERS[0],
    [selectedRosterId]
  );

  const enemyRoster = useMemo(
    () => ALL_ROSTERS.find((r) => r.id === enemyRosterId) || ALL_ROSTERS[2],
    [enemyRosterId]
  );

  const availableTacOps = useMemo(
    () => TAC_OPS.filter((t) => playerRoster.archetypes.includes(t.archetype)),
    [playerRoster]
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

  const toggleEquipment = (id: EquipmentId) => {
    sfx.playClick();
    setPlayerEquipment((prev) => {
      if (prev.includes(id)) {
        return prev.filter((x) => x !== id);
      }
      if (prev.length >= 2) {
        return [prev[1], id];
      }
      return [...prev, id];
    });
  };

  // Host polling when waiting for Guest to join Online PVP Room!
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
              playerRoster,
              enemyRoster: gRoster,
              killzone: kz,
              critOp: crit,
              playerTacOp: activeTacOp,
              enemyTacOp: gTac,
              playerPrimaryOp: primaryOp,
              enemyPrimaryOp: gMeta.primaryOp || 'crit',
              playerEquipment,
              enemyEquipment: gMeta.equipment || ['eq_frag_pack', 'eq_climbing_rope'],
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
    playerRoster,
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
            rosterId: playerRoster.id,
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
      setRoomStatusMsg('创建房间失败，请检查本地开发服务连接。');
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
            rosterId: playerRoster.id,
            tacOpId: activeTacOp.id,
            primaryOp,
            equipment: playerEquipment,
          },
        }),
      });
      const joinData = await joinRes.json();
      if (!joinData.ok) {
        setRoomStatusMsg(joinData.error || '房间不存在');
        return;
      }
      setRoomStatusMsg('已加入房间！正在等待房主同步杀戮区战场...');
      // Poll briefly until Host writes initial gameState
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

  const handleSelectFactionGroup = (group: FactionGroup) => {
    sfx.playClick();
    setSelectedFactionId(group.id);
    const firstRoster = group.rosters[0];
    setSelectedRosterId(firstRoster.id);
    const validTac = TAC_OPS.find((t) => firstRoster.archetypes.includes(t.archetype));
    if (validTac) setSelectedTacOpId(validTac.id);
    if (enemyRoster.factionId === group.id) {
      const alt = ALL_ROSTERS.find((r) => r.factionId !== group.id);
      if (alt) setEnemyRosterId(alt.id);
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

    const kz = KILLZONES.find((k) => k.id === killzoneId) || KILLZONES[0];
    const crit = CRIT_OPS.find((c) => c.id === critOpId) || CRIT_OPS[0];

    const initialState = createInitialGameState({
      mode,
      aiDifficulty,
      coachMode,
      isTutorial: autoSpotlightFirstRun,
      playerRoster,
      enemyRoster,
      killzone: kz,
      critOp: crit,
      playerTacOp: activeTacOp,
      enemyTacOp: activeEnemyTacOp,
      playerPrimaryOp: primaryOp,
      enemyPrimaryOp: mode === 'pvp' ? enemyPrimaryOp : 'crit',
      playerEquipment,
      enemyEquipment: ['eq_frag_pack', 'eq_climbing_rope'],
    });
    onStartBattleState(initialState);
  };

  return (
    <div className="setup-outer-shell">
      <header className="setup-topbar">
        <div className="setup-crest-row">
          <span className="crest-wings">🪽💀🪽</span>
          <h1>杀戮小队 · 暗黑像素战术</h1>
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
              className={`mode-switch-btn ${mode === 'online_pvp' ? 'active' : ''}`}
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
              {coachMode ? '💡 教练提示：开' : '💡 教练提示：关'}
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

        {/* Online Room PVP Panel when selected */}
        {mode === 'online_pvp' && (
          <div className="online-room-bar">
            <div className="online-room-actions">
              <button
                id="create-room-btn"
                type="button"
                className="ploy-cast-btn"
                onClick={handleCreateRoom}
              >
                🏠 作为蓝方房主创建房间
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

        <div className="setup-mobile-tabs">
          <button
            type="button"
            className={`mob-tab-btn ${mobileTab === 'faction' ? 'active' : ''}`}
            onClick={() => setMobileTab('faction')}
          >
            1. 选择杀戮小队 ({playerRoster.badgeIcon})
          </button>
          <button
            type="button"
            className={`mob-tab-btn ${mobileTab === 'mission' ? 'active' : ''}`}
            onClick={() => setMobileTab('mission')}
          >
            2. 地图、任务卡与装备
          </button>
        </div>
      </header>

      <main className="setup-columns">
        {/* LEFT COLUMN: Faction Cards */}
        <section
          className={`setup-col ${mobileTab === 'faction' ? 'mob-show' : 'mob-hide'}`}
        >
          <div className="col-section-banner">
            <span>选择我方杀戮小队 · SELECT KILL TEAM</span>
          </div>

          <div className="faction-card-stack">
            {FACTION_GROUPS.map((group) => {
              const isSelected = selectedFactionId === group.id;
              const activeGroupRoster = isSelected ? playerRoster : group.rosters[0];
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
                  <div className="faction-card-check">
                    {isSelected ? '☑' : '☐'}
                  </div>

                  <div className="faction-card-main">
                    <img
                      src={emblemUrl}
                      alt={group.name}
                      className="kt-pixel-img faction-emblem-img"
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
                      className="kt-pixel-img faction-hero-sprite"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* RIGHT COLUMN: Opponent, Killzone, Crit Op, Tac Op & Equipment */}
        <section
          className={`setup-col ${mobileTab === 'mission' ? 'mob-show' : 'mob-hide'}`}
        >
          <div className="col-section-banner">
            <span>对手、杀戮区地形、任务卡与战术装备</span>
          </div>

          <div className="setup-rule-callout">
            <div className="callout-head">
              <strong>
                {playerRoster.badgeIcon} {playerRoster.name} · 阵营核心能力
              </strong>
            </div>
            <p>{playerRoster.factionRuleDesc}</p>
            <div className="kt-coach-note">📖 {playerRoster.tabletopIntro}</div>
          </div>

          {mode !== 'online_pvp' && (
            <div className="setup-config-card">
              <div className="config-label-row">
                <span>
                  🎯 {mode === 'pve' ? '敌方 AI 对手小队' : '2P 红方对战小队'}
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

              {/* In Hotseat PVP, let 2P pick their Tac Op & Primary Op too! */}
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
                        ['tac', '战术卡'],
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

          {/* Killzone Selector */}
          <div className="setup-config-card">
            <div className="config-label-row">
              <span>🗺️ 选择杀戮区地图 (3张桌面经典主题地形)</span>
            </div>
            <div className="killzone-cards-grid">
              {KILLZONES.map((kz) => (
                <button
                  key={kz.id}
                  id={`select-killzone-${kz.id}`}
                  type="button"
                  className={`kz-choice-card ${killzoneId === kz.id ? 'active' : ''}`}
                  onClick={() => {
                    sfx.playClick();
                    setKillzoneId(kz.id);
                  }}
                >
                  <div className="kz-choice-title">{kz.name}</div>
                  <div className="kz-choice-sub">{kz.subtitle}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Theme Crit Op Card Selector */}
          <div className="setup-config-card">
            <div className="config-label-row">
              <span>🚩 主题主任务卡 · CRIT OP (4种任务机制 · 6VP)</span>
            </div>
            <div className="crit-cards-grid">
              {CRIT_OPS.map((co) => (
                <button
                  key={co.id}
                  id={`select-critop-${co.id}`}
                  type="button"
                  className={`crit-choice-card ${critOpId === co.id ? 'active' : ''}`}
                  onClick={() => {
                    sfx.playClick();
                    setCritOpId(co.id);
                  }}
                >
                  <div className="crit-choice-name">{co.name}</div>
                  <div className="crit-choice-desc">{co.shortRule}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Archetype Tac Op & Primary Op Secret Bet */}
          <div className="setup-config-card">
            <div className="config-label-row">
              <span>🃏 我方专属机密战术卡 · TAC OP (6VP)</span>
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
                  <div className="tac-arch-tag">{to.archetypeName}</div>
                  <div className="crit-choice-name">{to.name}</div>
                  <div className="crit-choice-desc">{to.scoringDesc}</div>
                </button>
              ))}
            </div>

            <div className="primary-op-bet-row">
              <span>🔒 秘密主攻押注 (终局最高 +3VP)：</span>
              <div className="diff-pills">
                {(
                  [
                    ['crit', '押注主任务'],
                    ['tac', '押注战术卡'],
                    ['kill', '押注歼灭分'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={`mini-pill ${primaryOp === val ? 'active' : ''}`}
                    onClick={() => setPrimaryOp(val)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Universal Tactical Equipment Selector (Pick 2) */}
          <div className="setup-config-card">
            <div className="config-label-row">
              <span>🛠️ 战前通用装备卡 · EQUIPMENT (任选 2 件：{playerEquipment.length}/2)</span>
            </div>
            <div className="crit-cards-grid">
              {EQUIPMENT_CARDS.map((eq) => {
                const chosen = playerEquipment.includes(eq.id);
                const meta = getEquipmentRichMeta(eq.id);
                return (
                  <button
                    key={eq.id}
                    id={`select-eq-${eq.id}`}
                    type="button"
                    className={`crit-choice-card ${chosen ? 'active' : ''}`}
                    onClick={() => toggleEquipment(eq.id)}
                  >
                    <div className="tac-arch-tag">{meta.tagLabel}</div>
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
        </section>
      </main>

      <footer className="setup-bottom-bar">
        <div className="squad-preview-header">
          <span>
            小队预览 ({playerRoster.name} · {playerRoster.operatives.length} 单位) ——{' '}
            <em>点击任意特工查看专属诡雷/特技与共享装备说明</em>
          </span>
        </div>

        <div className="squad-preview-strip">
          {playerRoster.operatives.map((op) => {
            const wgTags = getOperativeWargearTags(op);
            return (
              <button
                key={op.templateId}
                type="button"
                className="squad-portrait-tile"
                onClick={() => {
                  sfx.playClick();
                  setInspectTemplate(op);
                }}
                title={`查看 ${op.name} 武器、专属装备与特技详情`}
              >
                <img
                  src={getOperativeDataUrl(op, true)}
                  alt={op.shortName}
                  className="kt-pixel-img squad-portrait-img"
                />
                <span className="squad-portrait-name">{op.shortName}</span>
                {wgTags[0] && (
                  <span className="squad-wg-mini-tag">{wgTags[0]}</span>
                )}
              </button>
            );
          })}
        </div>

        {mode !== 'online_pvp' && (
          <button
            id="confirm-squad-launch-btn"
            type="button"
            className="kt-yellow-cta launch-btn"
            onClick={() => handleLaunch(false)}
          >
            <span>🛡️ 确认小队与卡组 · 部署进入杀戮区</span>
          </button>
        )}
      </footer>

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
