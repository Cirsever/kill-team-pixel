import React, { useState } from 'react';
import {
  type CommanderAccountProfile,
  exportOfflineSyncCode,
  importOfflineSyncCode,
  mergeAccountProfiles,
  normalizeCommanderAccount,
} from '../data/commanderProgression';
import { COMMANDER_AVATARS } from '../data/cosmetics';
import { platformAuth } from '../platform';
import { getSpriteArchetypeDataUrl } from '../renderer/pixelSprites';
import { sfx } from '../engine/sfx';

export interface AccountAuthModalProps {
  profile: CommanderAccountProfile;
  onUpdateProfile: (next: CommanderAccountProfile) => void;
  onClose: () => void;
}

export const AccountAuthModal: React.FC<AccountAuthModalProps> = ({
  profile,
  onUpdateProfile,
  onClose,
}) => {
  const [nicknameInput, setNicknameInput] = useState(profile.nickname);
  const [selectedAvatarId, setSelectedAvatarId] = useState(profile.avatarId);

  const [accountHandle, setAccountHandle] = useState(profile.accountHandle ?? '');
  const [passcode, setPasscode] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    tone: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);

  const [exportedCode, setExportedCode] = useState<string>('');
  const [importCodeInput, setImportCodeInput] = useState<string>('');

  const handleSaveIdentity = () => {
    const cleanName = nicknameInput.trim().slice(0, 24) || '新晋战团指挥官';
    sfx.playStormOrBuff();
    onUpdateProfile({
      ...profile,
      nickname: cleanName,
      avatarId: selectedAvatarId,
      updatedAt: Date.now(),
    });
    setNicknameInput(cleanName);
    setStatusNotice({
      tone: 'ok',
      text: `已更新指挥官档案：【${cleanName}】与新头像生效！`,
    });
  };

  const handleWebLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    sfx.playClick();
    setAuthBusy(true);
    setStatusNotice(null);

    try {
      const res = await platformAuth.loginWebAccount<CommanderAccountProfile>(
        accountHandle,
        passcode,
        profile
      );

      if (!res.ok || !res.data?.session) {
        setStatusNotice({
          tone: res.offline ? 'warn' : 'err',
          text: res.offline
            ? `${res.error || '当前处于离线环境'}。可使用下方「离线引继码」在设备间迁移存档！`
            : res.error || '账号登录或注册失败，请检查账号名与通行口令。',
        });
        return;
      }

      const { session, profile: remoteRaw } = res.data;
      const localPrepared: CommanderAccountProfile = {
        ...profile,
        uid: session.uid,
        authMode: 'web_account',
        accountHandle: session.accountHandle ?? accountHandle.trim(),
        updatedAt: Date.now(),
      };

      const merged = remoteRaw
        ? mergeAccountProfiles(localPrepared, normalizeCommanderAccount(remoteRaw))
        : localPrepared;

      const finalProfile: CommanderAccountProfile = {
        ...merged,
        uid: session.uid,
        authMode: 'web_account',
        accountHandle: session.accountHandle ?? accountHandle.trim(),
      };

      onUpdateProfile(finalProfile);
      setPasscode('');
      sfx.playStormOrBuff();
      setStatusNotice({
        tone: 'ok',
        text: `已登录并合并云端进度（@${finalProfile.accountHandle}）！本地解锁小队与外观已完整保留。`,
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleWeChatLogin = async () => {
    sfx.playClick();
    setAuthBusy(true);
    setStatusNotice(null);

    try {
      const res = await platformAuth.loginWeChatNative<CommanderAccountProfile>(profile);
      if (!res.ok || !res.data?.session) {
        setStatusNotice({
          tone: 'warn',
          text:
            res.error ||
            '当前为非微信原生环境，请在微信小程序/小游戏内使用一键微信登录，或使用上方 Web 账号 / 下方离线引继码。',
        });
        return;
      }

      const { session, profile: remoteRaw } = res.data;
      const localPrepared: CommanderAccountProfile = {
        ...profile,
        uid: session.uid,
        authMode: 'wechat',
        updatedAt: Date.now(),
      };
      const merged = remoteRaw
        ? mergeAccountProfiles(localPrepared, normalizeCommanderAccount(remoteRaw))
        : localPrepared;

      onUpdateProfile({
        ...merged,
        uid: session.uid,
        authMode: 'wechat',
      });
      sfx.playStormOrBuff();
      setStatusNotice({
        tone: 'ok',
        text: '微信一键授权成功！云端与本地进度已完成安全并集合并。',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCloudSync = async () => {
    sfx.playClick();
    setAuthBusy(true);
    setStatusNotice(null);
    try {
      const res = await platformAuth.syncProfileToCloud<CommanderAccountProfile>(profile);
      if (!res.ok || !res.data) {
        setStatusNotice({
          tone: res.offline ? 'warn' : 'err',
          text: res.offline
            ? '当前无在线同步服务（纯静态/离线环境），本地存档已自动保存，亦可导出离线引继码备份。'
            : res.error || '云端同步失败，请稍后重试。',
        });
        return;
      }

      const merged = mergeAccountProfiles(profile, normalizeCommanderAccount(res.data));
      onUpdateProfile(merged);
      sfx.playStormOrBuff();
      setStatusNotice({
        tone: 'ok',
        text: '☁️ 云端档案同步完成！等级、军功金币、小队与涂装收藏已保持最新。',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogoutToGuest = () => {
    sfx.playClick();
    const guestSession = platformAuth.logoutToGuest();
    onUpdateProfile({
      ...profile,
      uid: guestSession.uid,
      authMode: 'guest',
      accountHandle: undefined,
      updatedAt: Date.now(),
    });
    setStatusNotice({
      tone: 'warn',
      text: '已切换回游客本地模式（当前本机进度已完整保留，随时可重新登录同步）。',
    });
  };

  const handleGenerateAndCopySyncCode = async () => {
    sfx.playClick();
    const code = exportOfflineSyncCode(profile);
    setExportedCode(code);

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(code);
        setStatusNotice({
          tone: 'ok',
          text: '📋 已生成并复制离线引继码（含防篡改校验和）！可在任意手机/电脑浏览器直接导入。',
        });
        return;
      } catch {
        // Clipboard permission denied; fall through to manual copy notice
      }
    }
    setStatusNotice({
      tone: 'ok',
      text: '已生成离线引继码，请全选下方文本框内容复制保存。',
    });
  };

  const handleImportSyncCode = () => {
    sfx.playClick();
    const res = importOfflineSyncCode(importCodeInput);
    if (!res.ok) {
      setStatusNotice({
        tone: 'err',
        text: res.error,
      });
      return;
    }

    const merged = mergeAccountProfiles(profile, res.profile);
    onUpdateProfile(merged);
    setNicknameInput(merged.nickname);
    setSelectedAvatarId(merged.avatarId);
    setImportCodeInput('');
    sfx.playStormOrBuff();
    setStatusNotice({
      tone: 'ok',
      text: `📥 离线引继码导入合并成功！当前：Lv.${merged.level} · 🪙 ${merged.gold} · 已解锁 ${merged.unlockedRosterIds.length} 支小队。`,
    });
  };

  return (
    <div className="kt-modal-backdrop hub-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal hub-auth-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="指挥官账号与多端同步"
      >
        <button
          id="close-auth-modal-btn"
          type="button"
          className="kt-modal-close-x"
          onClick={onClose}
          title="关闭"
        >
          ✕
        </button>

        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>👤 指挥官档案 · 双端登录与跨端存档同步</span>
          <span className="kt-rivet-dot" />
        </div>

        {statusNotice && (
          <div className={`hub-notice-banner ${statusNotice.tone}`} role="status">
            {statusNotice.text}
          </div>
        )}

        {/* Section 1: Identity & 8 Chibi Avatars */}
        <section className="hub-auth-section">
          <div className="hub-auth-sec-head">
            <h3>🎖️ 指挥官昵称与 Q 版肖像（8 阵营代表）</h3>
            <span className="hub-uid-tag">UID: {profile.uid}</span>
          </div>

          <div className="hub-avatar-grid">
            {COMMANDER_AVATARS.map((av) => {
              const active = selectedAvatarId === av.id;
              const imgUrl = getSpriteArchetypeDataUrl(av.sprite);
              return (
                <button
                  key={av.id}
                  id={`pick-avatar-${av.id}`}
                  type="button"
                  className={`hub-avatar-option ${active ? 'active' : ''}`}
                  style={{
                    borderColor: active ? av.borderColor : undefined,
                  }}
                  onClick={() => {
                    sfx.playClick();
                    setSelectedAvatarId(av.id);
                  }}
                >
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={av.name}
                      className="kt-chibi-img hub-avatar-opt-img"
                    />
                  ) : (
                    <span>⚔️</span>
                  )}
                  <span className="hub-avatar-opt-name">{av.name}</span>
                  <small>{av.titleTag}</small>
                </button>
              );
            })}
          </div>

          <div className="hub-nickname-row">
            <input
              id="commander-nickname-input"
              type="text"
              maxLength={24}
              value={nicknameInput}
              onChange={(e) => setNicknameInput(e.target.value)}
              placeholder="输入指挥官称号（最多 24 字）"
              className="hub-text-input"
            />
            <button
              id="save-commander-identity-btn"
              type="button"
              className="hub-btn-brass"
              onClick={handleSaveIdentity}
            >
              💾 保存形象与昵称
            </button>
          </div>
        </section>

        {/* Section 2: Web Account + WeChat Mini-Program Auth + Cloud Sync */}
        <section className="hub-auth-section">
          <div className="hub-auth-sec-head">
            <h3>☁️ 双端账号登录与云端同步</h3>
            <span className={`hub-auth-badge ${profile.authMode === 'wechat' ? 'wechat' : profile.authMode === 'web_account' ? 'synced' : 'guest'}`}>
              {profile.authMode === 'wechat'
                ? '微信已授权'
                : profile.authMode === 'web_account'
                ? `Web账号 @${profile.accountHandle ?? ''}`
                : '当前：游客本地存档'}
            </span>
          </div>

          <p className="hub-auth-note">
            采用<strong>单调并集合并（Monotonic Union Merge）</strong>：登录后自动合并本地游客与云端已解锁小队、涂装、训练营与段位进度，绝不覆盖丢失战果。
          </p>

          <form className="hub-web-login-form" onSubmit={handleWebLogin}>
            <input
              id="web-auth-handle-input"
              type="text"
              value={accountHandle}
              onChange={(e) => setAccountHandle(e.target.value)}
              placeholder="账号名 (3~24 位字母/数字/中文)"
              className="hub-text-input"
              autoComplete="username"
            />
            <input
              id="web-auth-passcode-input"
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="通行口令 (至少 4 位，未注册自动创建)"
              className="hub-text-input"
              autoComplete="current-password"
            />
            <button
              id="web-auth-submit-btn"
              type="submit"
              className="hub-btn-gold"
              disabled={authBusy}
            >
              {authBusy ? '连接中...' : '🔐 Web 账号登录 / 注册'}
            </button>
          </form>

          <div className="hub-auth-action-row">
            <button
              id="wechat-native-auth-btn"
              type="button"
              className="hub-btn-wechat"
              disabled={authBusy}
              onClick={handleWeChatLogin}
            >
              💬 微信小程序一键登录
            </button>

            <button
              id="cloud-sync-now-btn"
              type="button"
              className="hub-btn-slate"
              disabled={authBusy}
              onClick={handleCloudSync}
            >
              ☁️ 立即云端同步
            </button>

            {profile.authMode !== 'guest' && (
              <button
                id="logout-to-guest-btn"
                type="button"
                className="hub-btn-subtle"
                onClick={handleLogoutToGuest}
              >
                切回游客态
              </button>
            )}
          </div>
        </section>

        {/* Section 3: Pure Offline Cross-Device Sync Code (KT2-...) */}
        <section className="hub-auth-section">
          <div className="hub-auth-sec-head">
            <h3>📋 纯离线跨端引继码（单文件离线版 / 无后端通用）</h3>
          </div>
          <p className="hub-auth-note">
            携带 FNV-1a 防篡改校验和的 <code>KT2-...</code> 档案码，在无服务器的离线单页版或跨手机/电脑浏览器间 100% 无损迁移。
          </p>

          <div className="hub-sync-code-box">
            <div className="hub-sync-col">
              <button
                id="export-sync-code-btn"
                type="button"
                className="hub-btn-brass"
                onClick={handleGenerateAndCopySyncCode}
              >
                📤 生成并复制引继码
              </button>
              {exportedCode && (
                <textarea
                  id="exported-sync-code-textarea"
                  readOnly
                  rows={2}
                  value={exportedCode}
                  className="hub-sync-textarea"
                  onFocus={(e) => e.currentTarget.select()}
                />
              )}
            </div>

            <div className="hub-sync-col">
              <textarea
                id="import-sync-code-textarea"
                rows={2}
                value={importCodeInput}
                onChange={(e) => setImportCodeInput(e.target.value)}
                placeholder="粘贴 KT2- 开头的引继码..."
                className="hub-sync-textarea"
              />
              <button
                id="import-sync-code-btn"
                type="button"
                className="hub-btn-slate"
                disabled={!importCodeInput.trim()}
                onClick={handleImportSyncCode}
              >
                📥 校验并合并导入档案
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
