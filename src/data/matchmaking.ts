import type { GameState, PuzzleMeta, TeamSide } from '../types/game';
import { platformStorage } from '../platform';
import {
  COMMANDER_ACCOUNT_STORAGE_KEY,
  LEGACY_PROFILE_STORAGE_KEY,
  ensureDailyReset,
  migrateLegacyProfileV1,
  normalizeCommanderAccount,
  type CommanderAccountProfile,
  type LegacyCommanderProfileV1,
} from './commanderProgression';
import {
  ROSTER_ANGELS_OF_DEATH,
  ROSTER_KOMMANDOS,
  ROSTER_PATHFINDERS,
  ROSTER_PLAGUE_MARINES,
  ROSTER_WOLF_SCOUTS,
} from './factions';
import { CRIT_OPS, KILLZONES, TAC_OPS } from './missions';
import { createInitialGameState } from '../engine/gameLogic';

// ==================== CHESS / GO KYU-DAN ELO RANK SYSTEM ====================

export interface CommanderProfile {
  elo: number;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
  bestStreak: number;
  clearedPuzzles: string[];
}

export interface RankTierInfo {
  title: string;
  danLabel: string;
  badgeIcon: string;
  accentColor: string;
  nextElo: number;
}

const PROFILE_STORAGE_KEY = LEGACY_PROFILE_STORAGE_KEY;

const DEFAULT_PROFILE: CommanderProfile = {
  elo: 1200,
  wins: 0,
  losses: 0,
  draws: 0,
  winStreak: 0,
  bestStreak: 0,
  clearedPuzzles: [],
};

export function getRankInfoFromElo(elo: number): RankTierInfo {
  const safeElo = Number.isFinite(elo) ? Math.max(950, Math.round(elo)) : 950;
  if (safeElo < 1080) {
    return {
      danLabel: '9级',
      title: '新血侦察学徒',
      badgeIcon: '🥉',
      accentColor: '#9eb0c7',
      nextElo: 1080,
    };
  }
  if (safeElo < 1160) {
    return {
      danLabel: '6级',
      title: '灰猎战术尖兵',
      badgeIcon: '🛡️',
      accentColor: '#6ec6ff',
      nextElo: 1160,
    };
  }
  if (safeElo < 1240) {
    return {
      danLabel: '3级',
      title: '老兵小队士官',
      badgeIcon: '⚔️',
      accentColor: '#7ee868',
      nextElo: 1240,
    };
  }
  if (safeElo < 1340) {
    return {
      danLabel: '初段',
      title: '狼卫近卫精锐',
      badgeIcon: '🐺',
      accentColor: '#ffd54f',
      nextElo: 1340,
    };
  }
  if (safeElo < 1460) {
    return {
      danLabel: '三段',
      title: '战团连队冠军',
      badgeIcon: '👑',
      accentColor: '#ffb74d',
      nextElo: 1460,
    };
  }
  if (safeElo < 1600) {
    return {
      danLabel: '五段',
      title: '芬里斯大狼主',
      badgeIcon: '🔥',
      accentColor: '#ff7043',
      nextElo: 1600,
    };
  }
  return {
    danLabel: '九段',
    title: '暗黑银河大宗师',
    badgeIcon: '🦅',
    accentColor: '#f5c242',
    nextElo: 2000,
  };
}

export function loadCommanderProfile(): CommanderProfile {
  try {
    const raw = platformStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE };
    const parsed = JSON.parse(raw) as Partial<CommanderProfile>;
    return {
      elo:
        typeof parsed.elo === 'number' && Number.isFinite(parsed.elo)
          ? Math.max(950, Math.round(parsed.elo))
          : 1200,
      wins: typeof parsed.wins === 'number' && Number.isFinite(parsed.wins) ? Math.max(0, Math.floor(parsed.wins)) : 0,
      losses: typeof parsed.losses === 'number' && Number.isFinite(parsed.losses) ? Math.max(0, Math.floor(parsed.losses)) : 0,
      draws: typeof parsed.draws === 'number' && Number.isFinite(parsed.draws) ? Math.max(0, Math.floor(parsed.draws)) : 0,
      winStreak: typeof parsed.winStreak === 'number' && Number.isFinite(parsed.winStreak) ? Math.max(0, Math.floor(parsed.winStreak)) : 0,
      bestStreak: typeof parsed.bestStreak === 'number' && Number.isFinite(parsed.bestStreak) ? Math.max(0, Math.floor(parsed.bestStreak)) : 0,
      clearedPuzzles: Array.isArray(parsed.clearedPuzzles)
        ? parsed.clearedPuzzles
        : [],
    };
  } catch {
    return { ...DEFAULT_PROFILE };
  }
}

export function saveCommanderProfile(profile: CommanderProfile): void {
  try {
    platformStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}

export function loadCommanderAccount(): CommanderAccountProfile {
  try {
    const rawV2 = platformStorage.getItem(COMMANDER_ACCOUNT_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as unknown;
      return ensureDailyReset(normalizeCommanderAccount(parsed));
    }
  } catch {
    // Fall through to legacy migration or fresh account
  }

  try {
    const rawV1 = platformStorage.getItem(LEGACY_PROFILE_STORAGE_KEY);
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1) as LegacyCommanderProfileV1;
      const migrated = ensureDailyReset(migrateLegacyProfileV1(parsedV1));
      platformStorage.setJson(COMMANDER_ACCOUNT_STORAGE_KEY, migrated);
      return migrated;
    }
  } catch {
    // Fall through to fresh account
  }

  const fresh = ensureDailyReset(normalizeCommanderAccount(null));
  platformStorage.setJson(COMMANDER_ACCOUNT_STORAGE_KEY, fresh);
  return fresh;
}

export function saveCommanderAccount(
  account: CommanderAccountProfile
): CommanderAccountProfile {
  const normalized = ensureDailyReset(normalizeCommanderAccount(account));
  const saved: CommanderAccountProfile = {
    ...normalized,
    updatedAt: Math.max(normalized.updatedAt, Date.now()),
  };
  platformStorage.setJson(COMMANDER_ACCOUNT_STORAGE_KEY, saved);
  const legacyMirror: CommanderProfile = {
    elo: saved.stats.elo,
    wins: saved.stats.wins,
    losses: saved.stats.losses,
    draws: saved.stats.draws,
    winStreak: saved.stats.winStreak,
    bestStreak: saved.stats.bestStreak,
    clearedPuzzles: [...saved.clearedPuzzles],
  };
  platformStorage.setJson(LEGACY_PROFILE_STORAGE_KEY, legacyMirror);
  return saved;
}

export function recordMatchOutcomeToProfile(
  outcome: 'win' | 'loss' | 'draw',
  aiDifficulty: 'recruit' | 'veteran',
  puzzleId?: string
): { updated: CommanderProfile; eloDelta: number } {
  const cur = loadCommanderProfile();
  const baseElo = Number.isFinite(cur.elo) ? Math.max(950, Math.round(cur.elo)) : 1200;

  if (puzzleId) {
    const nextCleared =
      outcome === 'win' && !cur.clearedPuzzles.includes(puzzleId)
        ? [...cur.clearedPuzzles, puzzleId]
        : cur.clearedPuzzles;
    const bonusElo =
      outcome === 'win' && !cur.clearedPuzzles.includes(puzzleId) ? 15 : 0;
    const updated: CommanderProfile = {
      ...cur,
      elo: baseElo + bonusElo,
      clearedPuzzles: nextCleared,
    };
    saveCommanderProfile(updated);
    return { updated, eloDelta: bonusElo };
  }

  const baseGain = aiDifficulty === 'veteran' ? 28 : 18;
  const baseLoss = aiDifficulty === 'veteran' ? -14 : -18;
  let eloDelta = 0;
  let wins = cur.wins;
  let losses = cur.losses;
  let draws = cur.draws;
  let winStreak = cur.winStreak;

  if (outcome === 'win') {
    wins += 1;
    winStreak += 1;
    eloDelta = baseGain + Math.min(12, (winStreak - 1) * 4);
  } else if (outcome === 'loss') {
    losses += 1;
    winStreak = 0;
    eloDelta = baseLoss;
  } else {
    draws += 1;
    eloDelta = 4;
  }

  const nextElo = Math.max(950, baseElo + eloDelta);
  const updated: CommanderProfile = {
    ...cur,
    elo: nextElo,
    wins,
    losses,
    draws,
    winStreak,
    bestStreak: Math.max(cur.bestStreak, winStreak),
  };
  saveCommanderProfile(updated);
  return { updated, eloDelta: nextElo - baseElo };
}

// ==================== CHESS-STYLE QUICK CHAT PHRASES ====================

export const QUICK_CHAT_PHRASES: string[] = [
  '承让承让，这步走位精妙！',
  '为了鲁斯与全父，准备接招吧！',
  '稳守掩体，看谁先沉不住气~',
  '快点出招吧，爆弹枪都等凉啦！',
  '哎呀失算，刚才这手大意了！',
];

export function pickAiReplyPhrase(playerMsg: string, activeSide: TeamSide): string {
  if (playerMsg.includes('快点')) {
    return '莫急莫急，本帅正在推演最佳枪线！';
  }
  if (playerMsg.includes('失算')) {
    return '哈哈，战棋落子无悔，不过你可以点悔棋哟！';
  }
  if (playerMsg.includes('承让')) {
    return '好棋好棋，棋逢对手痛快！';
  }
  return activeSide === 'player'
    ? '放马过来，我的防线固若金汤！'
    : '小心侧翼，下一手我要发力了！';
}

// ==================== CHESS-STYLE TACTICAL ENDGAME PUZZLES (残局闯关) ====================

export interface EndgamePuzzleDef {
  meta: PuzzleMeta;
  badgeIcon: string;
  playerFactionLabel: string;
  enemyFactionLabel: string;
  buildState: () => GameState;
}

export const ENDGAME_PUZZLES: EndgamePuzzleDef[] = [
  {
    badgeIcon: '❄️',
    playerFactionLabel: '太空野狼 · 狼群侦察兵',
    enemyFactionLabel: '钛帝国 · 磁轨火枪阵',
    meta: {
      id: 'puzzle_storm_ambush',
      title: '残局一：风雪破枪阵',
      difficultyLabel: '★☆☆ 入门 · 隐蔽冲锋课',
      goalDesc: '本回合内保持【▼隐蔽】发起风暴冲锋，近战击杀敌方【磁轨步枪手】！',
      hintText:
        '破局锦囊：侦察队长正处于 6" 元素风暴内，无需切换进攻即可直接点【⚔️ 冲锋】贴脸磁轨狙击手，随后点【🗡️ 近战】用寒霜战刃将其一击斩杀！',
      targetEnemyTemplateId: 'tau_rail',
      requireAllEnemiesSlain: true,
    },
    buildState: () => {
      const base = createInitialGameState({
        mode: 'pve',
        aiDifficulty: 'veteran',
        coachMode: true,
        playerRoster: ROSTER_WOLF_SCOUTS,
        enemyRoster: ROSTER_PATHFINDERS,
        killzone: KILLZONES[0],
        critOp: CRIT_OPS[0],
        playerTacOp: TAC_OPS[0],
        enemyTacOp: TAC_OPS[4],
        playerPrimaryOp: 'kill',
        enemyPrimaryOp: 'crit',
        playerEquipment: ['eq_smoke_grenade'],
        enemyEquipment: [],
      });

      const leader = base.operatives.find(
        (o) => o.template.templateId === 'ws_pack_leader'
      )!;
      const wolf = base.operatives.find(
        (o) => o.template.templateId === 'ws_fenrisian_wolf'
      )!;
      const rail = base.operatives.find(
        (o) => o.template.templateId === 'tau_rail'
      )!;

      const puzzleOps = [
        {
          ...leader,
          x: 11.0,
          y: 20.2,
          ap: 3,
          maxAp: 3,
          order: 'conceal' as const,
          activatedThisTurn: false,
        },
        {
          ...wolf,
          x: 13.8,
          y: 20.8,
          ap: 2,
          maxAp: 2,
          order: 'conceal' as const,
          activatedThisTurn: false,
        },
        {
          ...rail,
          x: 11.0,
          y: 14.8,
          hp: 6,
          maxHp: 8,
          order: 'engage' as const,
          onGuard: false,
          activatedThisTurn: true,
        },
      ];

      return {
        ...base,
        turningPoint: 3,
        phase: 'firefight',
        deployingSide: undefined,
        activeTurnSide: 'player',
        initiativeSide: 'player',
        selectedOperativeId: leader.uid,
        strategyInfo: {
          ...base.strategyInfo,
          rolled: true,
          decided: true,
          playerRoll: 6,
          enemyRoll: 2,
          winnerSide: 'player',
        },
        operatives: puzzleOps,
        zoneTokens: [
          {
            id: 'storm_player',
            type: 'storm',
            owner: 'player',
            x: 11.0,
            y: 17.5,
            radius: 6.0,
            label: '6" 元素风暴',
          },
        ],
        puzzleMeta: {
          id: 'puzzle_storm_ambush',
          title: '残局一：风雪破枪阵',
          difficultyLabel: '★☆☆ 入门 · 隐蔽冲锋课',
          goalDesc:
            '利用 6" 元素风暴直接【▼隐蔽冲锋】贴身并近战击杀敌方【磁轨步枪手】！',
          hintText:
            '点击底部红色【⚔️ 冲锋】→ 点击中场敌方磁轨步枪手贴近 → 点击【🗡️ 近战】完成斩杀！',
          targetEnemyTemplateId: 'tau_rail',
          requireAllEnemiesSlain: true,
        },
        battleLog: [
          '🧩【残局闯关 · 风雪破枪阵】：敌方磁轨狙击手正扼守中场目标 B！',
          '💡 破局提示：我方侦察队长身处 6" 元素风暴内，无需暴露为交战态，可直接【▼隐蔽冲锋】突袭斩首！',
        ],
      };
    },
  },
  {
    badgeIcon: '🧨',
    playerFactionLabel: '兽人特战兵（配重型捆绑炸药）',
    enemyFactionLabel: '死亡守卫 · 抱团瘟疫重甲',
    meta: {
      id: 'puzzle_breacha_dynamite',
      title: '残局二：破墙爆破奇袭',
      difficultyLabel: '★★☆ 进阶 · 阵营装备实战课',
      goalDesc:
        '指挥【破墙小子】直接穿过实心舱壁，投掷阵营装备【🧨重型捆绑炸药包】一次炸翻全部 2 名敌军！',
      hintText:
        '破局锦囊：破墙小子拥有「破壁冲撞」被动可无视实心黑墙移动！先点【🥾 移动】穿过正前方舱壁来到 (9.5", 17.5") 附近，再点【⚙️ 交互 → 🧨 投掷捆绑炸药包】瞄准两名瘟疫战士中间引爆！',
      requireAllEnemiesSlain: true,
    },
    buildState: () => {
      const base = createInitialGameState({
        mode: 'pve',
        aiDifficulty: 'veteran',
        coachMode: true,
        playerRoster: ROSTER_KOMMANDOS,
        enemyRoster: ROSTER_PLAGUE_MARINES,
        killzone: KILLZONES[1], // Gallowdark Space Hulk with solid walls!
        critOp: CRIT_OPS[1],
        playerTacOp: TAC_OPS[0],
        enemyTacOp: TAC_OPS[6],
        playerPrimaryOp: 'kill',
        enemyPrimaryOp: 'crit',
        playerEquipment: [],
        enemyEquipment: [],
        playerSquadCustom: {
          ork_breacha: {
            personalGearIds: ['ork_dynamite'],
            initialOrder: 'engage',
          },
        },
      });

      const breacha = base.operatives.find(
        (o) => o.template.templateId === 'ork_breacha'
      )!;
      const pm1 = base.operatives.filter((o) => o.side === 'enemy')[0];
      const pm2 = base.operatives.filter((o) => o.side === 'enemy')[1];

      const puzzleOps = [
        {
          ...breacha,
          x: 9.5,
          y: 21.6,
          ap: 2,
          maxAp: 2,
          order: 'engage' as const,
          activatedThisTurn: false,
        },
        {
          ...pm1,
          x: 9.2,
          y: 14.5,
          hp: 5,
          maxHp: 14,
          order: 'engage' as const,
          activatedThisTurn: true,
        },
        {
          ...pm2,
          x: 10.6,
          y: 14.8,
          hp: 5,
          maxHp: 14,
          order: 'engage' as const,
          activatedThisTurn: true,
        },
      ];

      return {
        ...base,
        turningPoint: 3,
        phase: 'firefight',
        deployingSide: undefined,
        activeTurnSide: 'player',
        initiativeSide: 'player',
        selectedOperativeId: breacha.uid,
        strategyInfo: {
          ...base.strategyInfo,
          rolled: true,
          decided: true,
          playerRoll: 5,
          enemyRoll: 3,
          winnerSide: 'player',
        },
        operatives: puzzleOps,
        puzzleMeta: {
          id: 'puzzle_breacha_dynamite',
          title: '残局二：破墙爆破奇袭',
          difficultyLabel: '★★☆ 进阶 · 阵营装备实战课',
          goalDesc:
            '让【破墙小子】穿墙突进并投掷【🧨重型捆绑炸药包】一举歼灭舱室内的 2 名残血瘟疫战士！',
          hintText:
            '① 点【🥾移动】直接穿过上方实心舱壁走到 (9.8", 18.0")；② 点【⚙️交互】选择【🧨投掷捆绑炸药包】点在两名敌军中间引爆！',
          requireAllEnemiesSlain: true,
        },
        battleLog: [
          '🧩【残局闯关 · 破墙爆破奇袭】：两具残血瘟疫重甲躲在密封舱壁后以为高枕无忧！',
          '💡 破局提示：破墙小子可无视实心舱壁移动，且身上挂载了 2EP 阵营大杀器【🧨重型捆绑炸药包】！',
        ],
      };
    },
  },
  {
    badgeIcon: '💨',
    playerFactionLabel: '死亡天使 · 星际战士连长',
    enemyFactionLabel: '死亡守卫 · 警戒重机枪封锁',
    meta: {
      id: 'puzzle_smoke_clutch',
      title: '残局三：浓烟绝杀夺旗',
      difficultyLabel: '★★★ 高手 · 烟雾破警戒夺点课',
      goalDesc:
        '连长仅剩 3 HP，敌方炮手正处于【👁️警戒架枪】待命！请巧用【💨烟雾手雷】安全踩占中场 B 点并执行【📡上传信号】反超夺胜！',
      hintText:
        '破局锦囊：连长有 3 点 AP！① 先点【⚙️交互 → 💨战术烟雾手雷】投在 B 点 (11", 15") 盖住自身落点；② 点【🥾移动】走进浓烟内的 B 点（受浓烟遮蔽大幅减免警戒伤害）；③ 再点【⚙️交互 → 📡点B：上传信号】绝杀得分！',
      targetObjectiveId: 'B',
    },
    buildState: () => {
      const base = createInitialGameState({
        mode: 'pve',
        aiDifficulty: 'veteran',
        coachMode: true,
        playerRoster: ROSTER_ANGELS_OF_DEATH,
        enemyRoster: ROSTER_PLAGUE_MARINES,
        killzone: KILLZONES[0],
        critOp: CRIT_OPS[0], // Transmission!
        playerTacOp: TAC_OPS[6],
        enemyTacOp: TAC_OPS[6],
        playerPrimaryOp: 'crit',
        enemyPrimaryOp: 'crit',
        playerEquipment: ['eq_smoke_grenade'],
        enemyEquipment: [],
      });

      const cap = base.operatives.find(
        (o) => o.template.templateId === 'sm_captain'
      )!;
      const gunner = base.operatives.find(
        (o) => o.template.templateId === 'pm_gunner'
      )!;

      const puzzleOps = [
        {
          ...cap,
          x: 11.0,
          y: 19.6,
          hp: 4,
          maxHp: 15,
          ap: 3,
          maxAp: 3,
          order: 'engage' as const,
          activatedThisTurn: false,
        },
        {
          ...gunner,
          x: 11.0,
          y: 9.8,
          hp: 14,
          maxHp: 14,
          order: 'engage' as const,
          onGuard: true,
          activatedThisTurn: true,
        },
      ];

      return {
        ...base,
        turningPoint: 4,
        phase: 'firefight',
        deployingSide: undefined,
        activeTurnSide: 'player',
        initiativeSide: 'player',
        selectedOperativeId: cap.uid,
        player: {
          ...base.player,
          score: { critVp: 4, tacVp: 2, killVp: 2, primaryBonusVp: 0 },
        },
        enemy: {
          ...base.enemy,
          score: { critVp: 4, tacVp: 2, killVp: 2, primaryBonusVp: 0 },
        },
        strategyInfo: {
          ...base.strategyInfo,
          rolled: true,
          decided: true,
          playerRoll: 6,
          enemyRoll: 4,
          winnerSide: 'player',
        },
        operatives: puzzleOps,
        puzzleMeta: {
          id: 'puzzle_smoke_clutch',
          title: '残局三：浓烟绝杀夺旗',
          difficultyLabel: '★★★ 高手 · 烟雾破警戒夺点课',
          goalDesc:
            '在连长不阵亡的前提下，用【💨烟雾手雷】掩护冲入中场 B 点并完成【📡上传加密信号】拿分绝杀！',
          hintText:
            '连长拥有 3AP：①【⚙️交互 → 💨战术烟雾手雷】丢在 B 点 (11", 15")；②【🥾移动】踏入 B 点浓烟圈；③【⚙️交互 → 📡点 B：上传加密信号】！',
          targetObjectiveId: 'B',
        },
        battleLog: [
          '🧩【残局闯关 · 浓烟绝杀夺旗】：终局 8:8 平分！敌方重炮手已开启【👁️警戒架枪】死锁中场 B 点！',
          '💡 破局提示：连长仅剩 4 HP，先投【💨战术烟雾手雷】封住 B 点再移动踩点上传信号即可绝杀！',
        ],
      };
    },
  },
];
