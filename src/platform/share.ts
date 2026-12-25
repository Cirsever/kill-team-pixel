import { detectPlatformKind, getWxGlobal } from './env';
import type { ShareInvitePayload } from './types';

interface ShareGlobalScope {
  __KT_BOOT_ROOM_CODE__?: string;
}

let latestSharePayload: ShareInvitePayload = {
  title: '《杀戮小队：战棋对弈》— 40K KT3E 战棋对弈',
};

let wxShareRegistered = false;

function normalizeRoomCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.trim();
  return /^\d{4}$/.test(clean) ? clean : null;
}

function getBootRoomInviteCode(): string | null {
  if (typeof window !== 'undefined' && window.location?.search) {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = normalizeRoomCode(params.get('room'));
      if (fromUrl) {
        return fromUrl;
      }
    } catch {
      // Ignore malformed search query
    }
  }

  const scope = globalThis as unknown as ShareGlobalScope;
  return normalizeRoomCode(scope.__KT_BOOT_ROOM_CODE__);
}

function publishRoomShareMeta(payload: ShareInvitePayload): void {
  const roomCode = normalizeRoomCode(payload.roomCode) ?? undefined;
  const query = payload.query ?? (roomCode ? `room=${roomCode}` : undefined);
  latestSharePayload = {
    roomCode,
    title: payload.title,
    query,
  };

  const wxObj = getWxGlobal();
  if (wxObj?.miniProgram && typeof wxObj.miniProgram.postMessage === 'function') {
    try {
      wxObj.miniProgram.postMessage({
        data: {
          type: 'KT_SHARE_ROOM',
          roomCode: roomCode ?? '',
          title: payload.title,
          query: query ?? '',
        },
      });
    } catch {
      // Ignore bridge postMessage errors
    }
  }

  if (
    detectPlatformKind() === 'wx_minigame' &&
    wxObj &&
    typeof wxObj.onShareAppMessage === 'function' &&
    !wxShareRegistered
  ) {
    wxShareRegistered = true;
    try {
      wxObj.onShareAppMessage(() => ({
        title: latestSharePayload.title,
        query: latestSharePayload.query,
      }));
    } catch {
      // Ignore unsupported hook
    }
  }
}

function buildWebInviteUrl(roomCode: string): string {
  if (typeof window === 'undefined' || !window.location) {
    return roomCode;
  }
  const { protocol, origin, pathname } = window.location;
  if (protocol === 'file:' || !origin || origin === 'null') {
    return roomCode;
  }
  return `${origin}${pathname}?room=${encodeURIComponent(roomCode)}`;
}

async function copyOrShareRoomInvite(
  roomCode: string
): Promise<{ copied: boolean; message: string }> {
  const clean = normalizeRoomCode(roomCode) ?? roomCode.trim();
  const title = `来《杀戮小队：战棋对弈》房间 ${clean} 一决胜负！`;
  publishRoomShareMeta({
    roomCode: clean,
    title,
    query: `room=${clean}`,
  });

  const kind = detectPlatformKind();

  if (kind === 'wx_webview') {
    return {
      copied: false,
      message: `已更新微信约战卡片（房间 ${clean}），点击右上角「···」即可转发邀请好友！`,
    };
  }

  if (kind === 'wx_minigame') {
    const wxObj = getWxGlobal();
    if (wxObj && typeof wxObj.shareAppMessage === 'function') {
      try {
        wxObj.shareAppMessage({ title, query: `room=${clean}` });
        return {
          copied: false,
          message: `已唤起微信好友约战邀请（房间 ${clean}）！`,
        };
      } catch {
        // Fall through to manual prompt
      }
    }
  }

  const inviteUrl = buildWebInviteUrl(clean);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      return {
        copied: true,
        message:
          inviteUrl === clean
            ? `已复制房间号【${clean}】，发给好友加入对弈！`
            : `已复制约战链接（房间 ${clean}），好友打开即可自动填入房间号！`,
      };
    } catch {
      // Fall through to fallback message
    }
  }

  return {
    copied: false,
    message: `请将 4 位房间号【${clean}】发给好友加入对弈！`,
  };
}

function getLatestShareMeta(): ShareInvitePayload {
  return { ...latestSharePayload };
}

export const platformShare = {
  getBootRoomInviteCode,
  publishRoomShareMeta,
  copyOrShareRoomInvite,
  getLatestShareMeta,
};
