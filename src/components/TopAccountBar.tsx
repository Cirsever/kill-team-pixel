import React, { useState } from 'react';
import {
  type CommanderAccountProfile,
  MAX_COMMANDER_LEVEL,
  PRESTIGE_OVERFLOW_XP,
  getCommanderLevelTitle,
  getXpRequiredForNextLevel,
} from '../data/commanderProgression';
import { getCommanderAvatarById } from '../data/cosmetics';
import { getRankInfoFromElo } from '../data/matchmaking';
import { ALL_ROSTERS } from '../data/factions';
import { KILLZONES } from '../data/missions';
import { getSpriteArchetypeDataUrl } from '../renderer/pixelSprites';
import { sfx } from '../engine/sfx';
import type { TacticalLibraryTab } from './TacticalLibraryModal';

export interface TopAccountBarProps {
  profile: CommanderAccountProfile;
  soundMuted: boolean;
  coachMode: boolean;
  onToggleMute: () => void;
  onToggleCoachMode: () => void;
  onResetTutorial: () => void;
  onOpenAuthModal: () => void;
  onJumpToShop: () => void;
  onOpenLibrary: (tab?: TacticalLibraryTab) => void;
  onOpenCodex: () => void;
  onOpenLlmModal: () => void;
  onOpenCareerTab?: () => void;
}

export const TopAccountBar: React.FC<TopAccountBarProps> = ({
  profile,
  soundMuted,
  coachMode,
  onToggleMute,
  onToggleCoachMode,
  onResetTutorial,
  onOpenAuthModal,
  onJumpToShop,
  onOpenLibrary,
  onOpenCodex,
  onOpenLlmModal,
  onOpenCareerTab,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);

  const avatar = getCommanderAvatarById(profile.avatarId);
  const avatarUrl = getSpriteArchetypeDataUrl(avatar.sprite);
  const rankInfo = getRankInfoFromElo(profile.stats.elo);
  const levelTitle = getCommanderLevelTitle(profile.level);
  const isMaxLevel = profile.level >= MAX_COMMANDER_LEVEL;
  const xpReq = isMaxLevel
    ? PRESTIGE_OVERFLOW_XP
    : getXpRequiredForNextLevel(profile.level);
  const xpPct = Math.min(100, Math.max(4, Math.round((profile.xp / Math.max(1, xpReq)) * 100)));

  const authBadgeLabel =
    profile.authMode === 'wechat'
      ? '微信已同步'
      : profile.authMode === 'web_account'
      ? '账号已同步'
      : '游客';

  const authBadgeClass =
    profile.authMode === 'wechat'
      ? 'wechat'
      : profile.authMode === 'web_account'
      ? 'synced'
      : 'guest';

  return (
    <header className="hub-top-account-bar" role="banner">
      {/* Left Cluster: Avatar, Nickname, Auth Status & Level/XP */}
      <div className="hub-bar-cluster hub-bar-left">
        <button
          id="top-account-auth-btn"
          type="button"
          className="hub-identity-pill"
          onClick={() => {
            sfx.playClick();
            setSettingsOpen(false);
            onOpenAuthModal();
          }}
          title="点击切换头像、修改昵称、登录账号或跨端同步存档"
        >
          <span
            className="hub-avatar-ring"
            style={{ borderColor: avatar.borderColor }}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={avatar.name}
                className="kt-chibi-img hub-avatar-img"
              />
            ) : (
              <span className="hub-avatar-fallback">⚔️</span>
            )}
          </span>
          <span className="hub-identity-text">
            <span className="hub-nickname">{profile.nickname}</span>
            <span className={`hub-auth-badge ${authBadgeClass}`}>
              {authBadgeLabel} ▾
            </span>
          </span>
        </button>

        <button
          id="top-level-pill-btn"
          type="button"
          className="hub-level-pill"
          onClick={() => {
            sfx.playClick();
            onOpenCareerTab?.();
          }}
          title={`${levelTitle} · ${
            isMaxLevel
              ? `满级溢出补给：${profile.xp}/${xpReq} XP → +50 🪙`
              : `距 Lv.${profile.level + 1} 还需 ${Math.max(0, xpReq - profile.xp)} XP`
          }`}
        >
          <span className="hub-level-top">
            <strong>Lv.{profile.level}</strong>
            <small>
              {profile.xp}/{xpReq}
            </small>
          </span>
          <span className="hub-xp-track">
            <span className="hub-xp-fill" style={{ width: `${xpPct}%` }} />
          </span>
        </button>
      </div>

      {/* Center Cluster: Gold Balance & Kyu/Dan ELO Rank */}
      <div className="hub-bar-cluster hub-bar-center">
        <button
          id="top-gold-shop-btn"
          type="button"
          className="hub-gold-pill"
          onClick={() => {
            sfx.playClick();
            setSettingsOpen(false);
            onJumpToShop();
          }}
          title="点击前往军械库与涂装商店招募小队或解锁外观"
        >
          <span className="hub-gold-icon">🪙</span>
          <strong className="hub-gold-amount">
            {profile.gold.toLocaleString()}
          </strong>
          <span className="hub-gold-plus">+</span>
        </button>

        <button
          id="top-rank-badge-btn"
          type="button"
          className="hub-rank-pill"
          style={{ borderColor: rankInfo.accentColor }}
          onClick={() => {
            sfx.playClick();
            onOpenCareerTab?.();
          }}
          title={`${rankInfo.title} · 棋力积分 ${profile.stats.elo}（下一段位 ${rankInfo.nextElo}）`}
        >
          <span>{rankInfo.badgeIcon}</span>
          <strong style={{ color: rankInfo.accentColor }}>
            {rankInfo.danLabel}
          </strong>
          <small>{profile.stats.elo}</small>
        </button>
      </div>

      {/* Right Cluster: Compact Sound, Tactical Library & Settings Popover */}
      <div className="hub-bar-cluster hub-bar-right">
        <button
          id="top-mute-btn"
          type="button"
          className="hub-icon-btn"
          onClick={() => {
            onToggleMute();
          }}
          title={soundMuted ? '点击开启音效' : '点击静音'}
          aria-label={soundMuted ? '开启音效' : '静音'}
        >
          {soundMuted ? '🔇' : '🔊'}
        </button>

        <button
          id="top-library-btn"
          type="button"
          className="hub-icon-btn hub-library-btn"
          onClick={() => {
            sfx.playClick();
            setSettingsOpen(false);
            onOpenLibrary('maps');
          }}
          title={`打开战术馆：浏览全部 ${KILLZONES.length} 张战区地图与 ${ALL_ROSTERS.length} 支杀戮小队团策`}
        >
          <span>📖</span>
          <span className="hub-btn-label">战术馆</span>
        </button>

        <div className="hub-settings-anchor">
          <button
            id="top-settings-btn"
            type="button"
            className={`hub-icon-btn ${settingsOpen ? 'active' : ''}`}
            onClick={() => {
              sfx.playClick();
              setSettingsOpen((v) => !v);
            }}
            title="设置、局内教练引导与 AI 模型配置"
            aria-expanded={settingsOpen}
          >
            <span>⚙️</span>
            <span className="hub-btn-label">设置</span>
          </button>

          {settingsOpen && (
            <div
              className="hub-settings-popover"
              role="menu"
              aria-label="指挥官快捷设置"
            >
              <div className="hub-popover-head">
                <strong>⚙️ 指挥官设置</strong>
                <button
                  type="button"
                  className="hub-popover-close"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="关闭设置"
                >
                  ✕
                </button>
              </div>

              <button
                id="settings-toggle-coach-btn"
                type="button"
                className="hub-popover-item"
                onClick={() => {
                  sfx.playClick();
                  onToggleCoachMode();
                }}
              >
                <span>🧭 局内智能战术教练</span>
                <strong className={coachMode ? 'status-on' : 'status-off'}>
                  {coachMode ? '开启' : '关闭'}
                </strong>
              </button>

              <button
                id="settings-open-llm-btn"
                type="button"
                className="hub-popover-item"
                onClick={() => {
                  sfx.playClick();
                  setSettingsOpen(false);
                  onOpenLlmModal();
                }}
              >
                <span>🤖 AI 战术大脑模型配置</span>
                <small>OpenAI / Ollama ▸</small>
              </button>

              <button
                id="settings-open-codex-btn"
                type="button"
                className="hub-popover-item"
                onClick={() => {
                  sfx.playClick();
                  setSettingsOpen(false);
                  onOpenCodex();
                }}
              >
                <span>📚 KT3E 规则速通词典</span>
                <small>对照桌游 ▸</small>
              </button>

              <button
                id="settings-reset-tutorial-btn"
                type="button"
                className="hub-popover-item"
                onClick={() => {
                  sfx.playClick();
                  onResetTutorial();
                  setSettingsOpen(false);
                }}
              >
                <span>🎓 重置局内新手聚光灯</span>
                <small>重新引导</small>
              </button>

              <button
                id="settings-open-auth-btn"
                type="button"
                className="hub-popover-item"
                onClick={() => {
                  sfx.playClick();
                  setSettingsOpen(false);
                  onOpenAuthModal();
                }}
              >
                <span>☁️ 账号登录与跨端同步</span>
                <small>{authBadgeLabel} ▸</small>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
