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
import { getSpriteArchetypeDataUrl } from '../renderer/pixelSprites';
import { sfx } from '../engine/sfx';
import type { TacticalLibraryTab } from './TacticalLibraryModal';

export interface TopAccountBarProps {
  profile: CommanderAccountProfile;
  soundMuted: boolean;
  bgmMuted?: boolean;
  coachMode: boolean;
  llmEnabled?: boolean;
  onToggleMute: () => void;
  onToggleBgmMute?: () => void;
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
  bgmMuted = false,
  coachMode,
  llmEnabled = false,
  onToggleMute,
  onToggleBgmMute,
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

  const authBadgeLabel =
    profile.authMode === 'wechat'
      ? '微信同步'
      : profile.authMode === 'web_account'
      ? '云端同步'
      : '游客';

  const authBadgeClass =
    profile.authMode === 'wechat'
      ? 'wechat'
      : profile.authMode === 'web_account'
      ? 'synced'
      : 'guest';

  const handleOpenCommanderHub = () => {
    sfx.playClick();
    setSettingsOpen(false);
    if (onOpenCareerTab) {
      onOpenCareerTab();
    } else {
      onOpenAuthModal();
    }
  };

  return (
    <header className="hub-top-account-bar" role="banner">
      {/* Left Cluster: Single Restrained Commander Pill (Nickname · Lv.X · Rank) */}
      <div className="hub-bar-cluster hub-bar-left">
        <button
          id="top-account-auth-btn"
          type="button"
          className="hub-identity-pill"
          onClick={handleOpenCommanderHub}
          title={`${levelTitle} · 棋力 ${profile.stats.elo} · ${
            isMaxLevel
              ? `满级溢出补给 ${profile.xp}/${xpReq} XP`
              : `经验 ${profile.xp}/${xpReq} XP`
          } · 点击查看指挥官生涯与跨端存档同步`}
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
              <span className="hub-avatar-fallback" aria-hidden="true">
                KT
              </span>
            )}
            <span
              className={`hub-auth-dot ${authBadgeClass}`}
              aria-hidden="true"
            />
          </span>
          <span className="hub-identity-text">
            <span className="hub-nickname">{profile.nickname}</span>
            <span className="hub-id-sep" aria-hidden="true">
              ·
            </span>
            <span className="hub-id-lv">Lv.{profile.level}</span>
            <span className="hub-id-sep" aria-hidden="true">
              ·
            </span>
            <span className="hub-id-rank">{rankInfo.danLabel}</span>
          </span>
        </button>
      </div>

      {/* Right Cluster: Gold Balance, AI Endpoint Status & Settings Gear */}
      <div className="hub-bar-cluster hub-bar-right">
        <button
          id="top-gold-shop-btn"
          type="button"
          className="hub-gold-pill"
          onClick={() => {
            sfx.playClick();
            setSettingsOpen(false);
            onJumpToShop();
          }}
          title="前往小队军械库解锁小队或纯外观涂装"
        >
          <span className="hub-gold-dot" aria-hidden="true" />
          <strong className="hub-gold-amount">
            {profile.gold.toLocaleString()}
          </strong>
          <span className="hub-gold-unit">金币</span>
        </button>

        <button
          id="top-llm-btn"
          type="button"
          className={`hub-icon-btn hub-llm-btn ${llmEnabled ? 'connected' : ''}`}
          onClick={() => {
            sfx.playClick();
            setSettingsOpen(false);
            onOpenLlmModal();
          }}
          title={
            llmEnabled
              ? '外部大模型 AI 接口已启用，点击调整配置'
              : '配置外部大模型 AI 战术接口（OpenAI / Ollama）'
          }
        >
          <span
            className={`hub-status-led ${llmEnabled ? 'on' : ''}`}
            aria-hidden="true"
          />
          <span>AI接口</span>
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
            title="终端设置：音效、战术教练、规则词典与账号同步"
            aria-label="设置"
            aria-expanded={settingsOpen}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M10 13.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z"
                stroke="currentColor"
                strokeWidth="1.7"
              />
              <path
                d="M16.4 12.2a1.3 1.3 0 0 0 .26 1.43l.05.05a1.58 1.58 0 1 1-2.24 2.24l-.05-.05a1.3 1.3 0 0 0-1.43-.26 1.3 1.3 0 0 0-.79 1.19v.14a1.58 1.58 0 1 1-3.16 0v-.07a1.3 1.3 0 0 0-.85-1.19 1.3 1.3 0 0 0-1.43.26l-.05.05a1.58 1.58 0 1 1-2.24-2.24l.05-.05a1.3 1.3 0 0 0 .26-1.43 1.3 1.3 0 0 0-1.19-.79h-.14a1.58 1.58 0 1 1 0-3.16h.07a1.3 1.3 0 0 0 1.19-.85 1.3 1.3 0 0 0-.26-1.43l-.05-.05a1.58 1.58 0 1 1 2.24-2.24l.05.05a1.3 1.3 0 0 0 1.43.26h.06a1.3 1.3 0 0 0 .79-1.19v-.14a1.58 1.58 0 1 1 3.16 0v.07a1.3 1.3 0 0 0 .79 1.19 1.3 1.3 0 0 0 1.43-.26l.05-.05a1.58 1.58 0 1 1 2.24 2.24l-.05.05a1.3 1.3 0 0 0-.26 1.43v.06a1.3 1.3 0 0 0 1.19.79h.14a1.58 1.58 0 1 1 0 3.16h-.07a1.3 1.3 0 0 0-1.19.79Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="hub-btn-label">设置</span>
          </button>

          {settingsOpen && (
            <div
              className="hub-settings-popover"
              role="menu"
              aria-label="指挥官终端设置"
            >
              <div className="hub-popover-head">
                <strong>终端设置</strong>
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
                id="top-mute-btn"
                type="button"
                className="hub-popover-item"
                onClick={() => {
                  onToggleMute();
                }}
              >
                <span>战棋音效</span>
                <strong className={!soundMuted ? 'status-on' : 'status-off'}>
                  {soundMuted ? '已静音' : '开启'}
                </strong>
              </button>

              {onToggleBgmMute && (
                <button
                  id="top-bgm-mute-btn"
                  type="button"
                  className="hub-popover-item"
                  onClick={() => {
                    onToggleBgmMute();
                  }}
                >
                  <span>战区背景音</span>
                  <strong className={!bgmMuted ? 'status-on' : 'status-off'}>
                    {bgmMuted ? '已静音' : '开启'}
                  </strong>
                </button>
              )}

              <button
                id="settings-toggle-coach-btn"
                type="button"
                className="hub-popover-item"
                onClick={() => {
                  sfx.playClick();
                  onToggleCoachMode();
                }}
              >
                <span>局内战术教练</span>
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
                <span>AI 战术模型接口</span>
                <small>{llmEnabled ? '已启用 ▸' : '未启用 ▸'}</small>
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
                <span>KT3E 规则速览</span>
                <small>对照桌游 ▸</small>
              </button>

              <button
                id="settings-open-library-btn"
                type="button"
                className="hub-popover-item"
                onClick={() => {
                  sfx.playClick();
                  setSettingsOpen(false);
                  onOpenLibrary('maps');
                }}
              >
                <span>战区与小队百科</span>
                <small>打开 ▸</small>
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
                <span>重置局内新手引导</span>
                <small>重置</small>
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
                <span>账号与跨端同步</span>
                <small>{authBadgeLabel} ▸</small>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
