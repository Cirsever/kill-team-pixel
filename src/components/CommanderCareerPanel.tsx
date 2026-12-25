import React, { useMemo } from 'react';
import {
  type CommanderAccountProfile,
  MAX_COMMANDER_LEVEL,
  PRESTIGE_OVERFLOW_GOLD,
  PRESTIGE_OVERFLOW_XP,
  getCommanderLevelTitle,
  getLevelMilestones,
  getXpRequiredForNextLevel,
} from '../data/commanderProgression';
import {
  TOTAL_COLLECTIBLE_COSMETICS,
  getCommanderAvatarById,
} from '../data/cosmetics';
import { BOOTCAMP_STAGES } from '../data/bootcamp';
import { ALL_ROSTERS, FACTION_GROUPS } from '../data/factions';
import { ENDGAME_PUZZLES, getRankInfoFromElo } from '../data/matchmaking';
import { CRIT_OPS, KILLZONES, TAC_OPS } from '../data/missions';
import { getSpriteArchetypeDataUrl } from '../renderer/pixelSprites';
import { sfx } from '../engine/sfx';
import type { TacticalLibraryTab } from './TacticalLibraryModal';

export interface CommanderCareerPanelProps {
  profile: CommanderAccountProfile;
  onOpenAuthModal: () => void;
  onOpenLibrary: (tab?: TacticalLibraryTab) => void;
  onJumpToArmory: () => void;
}

export const CommanderCareerPanel: React.FC<CommanderCareerPanelProps> = ({
  profile,
  onOpenAuthModal,
  onOpenLibrary,
  onJumpToArmory,
}) => {
  const avatar = getCommanderAvatarById(profile.avatarId);
  const avatarUrl = getSpriteArchetypeDataUrl(avatar.sprite);
  const rankInfo = useMemo(
    () => getRankInfoFromElo(profile.stats.elo),
    [profile.stats.elo]
  );
  const milestones = useMemo(() => getLevelMilestones(), []);

  const isMaxLevel = profile.level >= MAX_COMMANDER_LEVEL;
  const xpReq = isMaxLevel
    ? PRESTIGE_OVERFLOW_XP
    : getXpRequiredForNextLevel(profile.level);
  const xpPct = Math.min(
    100,
    Math.max(4, Math.round((profile.xp / Math.max(1, xpReq)) * 100))
  );

  const winRate =
    profile.stats.totalMatches > 0
      ? Math.round((profile.stats.wins / profile.stats.totalMatches) * 100)
      : 0;

  const rosterPct = Math.round(
    (profile.unlockedRosterIds.length / Math.max(1, ALL_ROSTERS.length)) * 100
  );
  const cosmeticPct = Math.round(
    (profile.ownedCosmeticIds.length /
      Math.max(1, TOTAL_COLLECTIBLE_COSMETICS)) *
      100
  );

  const authLabel =
    profile.authMode === 'wechat'
      ? '微信已授权同步'
      : profile.authMode === 'web_account'
      ? `Web 账号 @${profile.accountHandle ?? ''}`
      : '本地游客存档';

  return (
    <div className="hub-panel-stack">
      {/* 1. Commander Profile Overview & Sync Card */}
      <section className="hub-career-hero">
        <div className="hub-career-id-col">
          <div
            className="hub-career-avatar-frame"
            style={{ borderColor: avatar.borderColor }}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={avatar.name}
                className="kt-chibi-img hub-career-avatar-img"
              />
            ) : (
              <span>⚔️</span>
            )}
            <span
              className="hub-career-dan-chip"
              style={{ background: rankInfo.accentColor }}
            >
              {rankInfo.badgeIcon} {rankInfo.danLabel}
            </span>
          </div>

          <div className="hub-career-meta">
            <div className="hub-career-name-row">
              <h2>{profile.nickname}</h2>
              <span className="hub-level-tag">
                Lv.{profile.level} · {getCommanderLevelTitle(profile.level)}
              </span>
            </div>
            <div className="hub-career-sub-row">
              <span>{authLabel}</span>
              <span>· UID: {profile.uid}</span>
              <span>· 🪙 {profile.gold.toLocaleString()} 军功金币</span>
            </div>

            <div className="hub-career-xp-wrap">
              <div className="hub-career-xp-head">
                <span>
                  {isMaxLevel
                    ? `👑 满级战备循环（每 ${PRESTIGE_OVERFLOW_XP} XP 转化 +${PRESTIGE_OVERFLOW_GOLD} 🪙）`
                    : `经验进度：${profile.xp} / ${xpReq} XP（升至 Lv.${profile.level + 1}）`}
                </span>
                <strong>{xpPct}%</strong>
              </div>
              <div className="hub-progress-bar">
                <div className="hub-progress-fill gold" style={{ width: `${xpPct}%` }} />
              </div>
            </div>
          </div>
        </div>

        <div className="hub-career-actions">
          <button
            id="career-open-auth-btn"
            type="button"
            className="hub-btn-gold"
            onClick={() => {
              sfx.playClick();
              onOpenAuthModal();
            }}
          >
            👤 换头像 / 登录账号 / 跨端同步
          </button>
        </div>
      </section>

      {/* 2. Combat Career Stats & Collection Progress */}
      <div className="hub-career-two-col">
        <section className="hub-card-section">
          <div className="hub-card-sec-head">
            <h3>📊 竞技战绩与棋力段位</h3>
            <span
              className="hub-progress-badge"
              style={{ borderColor: rankInfo.accentColor, color: rankInfo.accentColor }}
            >
              {rankInfo.badgeIcon} {rankInfo.title} · {profile.stats.elo} ELO
            </span>
          </div>

          <div className="hub-stats-grid">
            <div className="hub-stat-tile">
              <small>胜 / 负 / 和</small>
              <strong>
                {profile.stats.wins} / {profile.stats.losses} / {profile.stats.draws}
              </strong>
            </div>
            <div className="hub-stat-tile">
              <small>总胜率</small>
              <strong>{winRate}%</strong>
            </div>
            <div className="hub-stat-tile">
              <small>当前 / 最高连胜</small>
              <strong>
                🔥 {profile.stats.winStreak} / {profile.stats.bestStreak}
              </strong>
            </div>
            <div className="hub-stat-tile">
              <small>累计战局 / 总 VP</small>
              <strong>
                {profile.stats.totalMatches} 局 · {profile.stats.totalVpScored} VP
              </strong>
            </div>
          </div>
        </section>

        <section className="hub-card-section">
          <div className="hub-card-sec-head">
            <h3>🏆 军械收藏与闯关进度</h3>
            <button
              type="button"
              className="hub-btn-subtle"
              onClick={() => {
                sfx.playClick();
                onJumpToArmory();
              }}
            >
              前往军械库 ▸
            </button>
          </div>

          <div className="hub-collection-bars">
            <div className="hub-col-item">
              <div className="hub-col-head">
                <span>🎖️ 已招募杀戮小队</span>
                <strong>
                  {profile.unlockedRosterIds.length} / {ALL_ROSTERS.length} 小队
                </strong>
              </div>
              <div className="hub-progress-bar">
                <div
                  className="hub-progress-fill cyan"
                  style={{ width: `${rosterPct}%` }}
                />
              </div>
            </div>

            <div className="hub-col-item">
              <div className="hub-col-head">
                <span>🎨 涂装与风格外观收藏</span>
                <strong>
                  {profile.ownedCosmeticIds.length} / {TOTAL_COLLECTIBLE_COSMETICS} 涂装
                </strong>
              </div>
              <div className="hub-progress-bar">
                <div
                  className="hub-progress-fill gold"
                  style={{ width: `${cosmeticPct}%` }}
                />
              </div>
            </div>

            <div className="hub-col-summary-pills">
              <span>
                🎓 训练营：{profile.bootcampCompletedStages.length} /{' '}
                {BOOTCAMP_STAGES.length}
              </span>
              <span>
                🧩 残局：{profile.clearedPuzzles.length} / {ENDGAME_PUZZLES.length}
              </span>
              <span>📅 今日胜场：{profile.dailyWinCount} 胜</span>
            </div>
          </div>
        </section>
      </div>

      {/* 3. Lv.1 ~ Lv.30 Commander Level Milestone Track */}
      <section className="hub-card-section">
        <div className="hub-card-sec-head">
          <div>
            <h3>🌟 指挥官等级里程碑（Lv.1 ~ Lv.{MAX_COMMANDER_LEVEL}）</h3>
            <p>
              普通升级奖励 +100 🪙，每逢 5 级大里程碑奖励 +150 ~ +400 🪙 并晋升帝国军衔头衔；满级后每 200 XP 永久循环转化 +50 🪙。
            </p>
          </div>
          <span className="hub-progress-badge">
            当前 Lv.{profile.level} / {MAX_COMMANDER_LEVEL}
          </span>
        </div>

        <div className="hub-milestone-track">
          {milestones.map((m) => {
            const reached = profile.level >= m.level;
            const current = profile.level === m.level;
            return (
              <div
                key={m.level}
                className={`hub-milestone-node ${reached ? 'reached' : ''} ${
                  current ? 'current' : ''
                } ${m.isMajorMilestone ? 'major' : ''}`}
              >
                <div className="hub-ms-lv">
                  Lv.{m.level}
                  {current && <em>当前</em>}
                </div>
                <div className="hub-ms-reward">
                  {m.level === 1 ? '启程 +200 🪙' : `+${m.goldReward} 🪙`}
                </div>
                <div className="hub-ms-title">{m.title}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Dynamic Tactical Library & Codex Launcher (Zero Hardcoded Counts!) */}
      <section className="hub-library-launcher">
        <div className="hub-ll-copy">
          <div className="hub-ll-kicker">📚 局外研习室 · KT3E 官方战术档案馆</div>
          <h3>
            完整收录 {KILLZONES.length} 张战区地图、{FACTION_GROUPS.length} 大阵营 /{' '}
            {ALL_ROSTERS.length} 支杀戮小队与 {CRIT_OPS.length + TAC_OPS.length} 张任务卡
          </h3>
          <p>
            随时查阅全部 {KILLZONES.length} 张立体杀戮区 1F/2F 地形解析、开局双 D6 抽签流程、各阵营团策连招与桌面规则速查。
          </p>
        </div>

        <div className="hub-ll-actions">
          <button
            id="career-open-maps-btn"
            type="button"
            className="hub-btn-brass"
            onClick={() => {
              sfx.playClick();
              onOpenLibrary('maps');
            }}
          >
            🗺️ 浏览 {KILLZONES.length} 张战区地图
          </button>
          <button
            id="career-open-missions-btn"
            type="button"
            className="hub-btn-slate"
            onClick={() => {
              sfx.playClick();
              onOpenLibrary('missions');
            }}
          >
            🎯 双 D6 流程 &amp; 任务卡
          </button>
          <button
            id="career-open-factions-btn"
            type="button"
            className="hub-btn-gold"
            onClick={() => {
              sfx.playClick();
              onOpenLibrary('factions');
            }}
          >
            🏴 {ALL_ROSTERS.length} 支杀戮小队团策库 ▸
          </button>
        </div>
      </section>
    </div>
  );
};
