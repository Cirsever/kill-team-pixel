export type {
  ApiRequestOptions,
  ApiResult,
  AuthSession,
  ExternalHttpResponse,
  ExternalRequestInit,
  RoomApiResponse,
  RoomEntry,
  RuntimePlatformKind,
  SafeAreaMetrics,
  ShareInvitePayload,
  WebAudioLikeContext,
  WxGlobalLike,
  WxMenuButtonRectLike,
  WxRequestOptions,
  WxWindowInfoLike,
} from './types';

export {
  detectPlatformKind,
  getApiBaseUrl,
  getWxGlobal,
  isOfflineStandalone,
  isStaticPagesHostWithoutApi,
  platformEnv,
} from './env';
export { platformStorage } from './storage';
export { apiClient, ExternalHttpError, getApiBearerToken, setApiBearerToken } from './apiClient';
export { AUTH_SESSION_STORAGE_KEY, platformAuth } from './auth';
export { platformAudio } from './audio';
export { platformViewport } from './viewport';
export { platformShare } from './share';

import { apiClient } from './apiClient';
import { platformAudio } from './audio';
import { platformAuth } from './auth';
import { platformEnv } from './env';
import { platformShare } from './share';
import { platformStorage } from './storage';
import { platformViewport } from './viewport';

export const platform = {
  env: platformEnv,
  storage: platformStorage,
  apiClient,
  auth: platformAuth,
  audio: platformAudio,
  viewport: platformViewport,
  share: platformShare,
};
