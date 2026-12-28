export type RuntimePlatformKind = 'web' | 'web_standalone' | 'wx_webview' | 'wx_minigame';

export interface SafeAreaMetrics {
  safeTopPx: number;
  safeBottomPx: number;
  capsuleTopPx: number;
  capsuleBottomPx: number;
  capsulePadRightPx: number;
}

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  offline?: boolean;
  status?: number;
}

export interface AuthSession {
  uid: string;
  authMode: 'guest' | 'web_account' | 'wechat';
  token?: string;
  nickname?: string;
  accountHandle?: string;
}

export interface ShareInvitePayload {
  roomCode?: string;
  title: string;
  query?: string;
}

export interface WebAudioLikeContext {
  readonly currentTime: number;
  readonly state: 'suspended' | 'running' | 'closed';
  readonly destination: AudioNode;
  readonly sampleRate?: number;
  resume(): Promise<void>;
  suspend?(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
  createBiquadFilter?(): BiquadFilterNode;
  createBuffer?(numOfChannels: number, length: number, sampleRate: number): AudioBuffer;
  createBufferSource?(): AudioBufferSourceNode;
  decodeAudioData?(audioData: ArrayBuffer): Promise<AudioBuffer>;
  createStereoPanner?(): StereoPannerNode;
  createDynamicsCompressor?(): DynamicsCompressorNode;
}

export interface RoomEntry {
  code: string;
  status: 'waiting' | 'playing';
  hostMeta?: Record<string, unknown>;
  guestMeta?: Record<string, unknown>;
  gameState?: Record<string, unknown> | null;
  updatedAt: number;
}

export interface RoomApiResponse {
  ok: boolean;
  room?: RoomEntry;
  error?: string;
}

export interface ApiRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
  token?: string;
}

export interface ExternalRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export interface ExternalHttpResponse {
  ok: boolean;
  status: number;
  json<T = unknown>(): Promise<T>;
  text(): Promise<string>;
}

export interface WxRequestOptions {
  url: string;
  method?: string;
  header?: Record<string, string>;
  data?: unknown;
  dataType?: string;
  success?: (res: { statusCode: number; data: unknown }) => void;
  fail?: (err: { errMsg?: string }) => void;
}

export interface WxWindowInfoLike {
  windowWidth?: number;
  windowHeight?: number;
  screenHeight?: number;
  statusBarHeight?: number;
  safeArea?: {
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
    width?: number;
    height?: number;
  };
}

export interface WxMenuButtonRectLike {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  width?: number;
  height?: number;
}

export interface WxGlobalLike {
  getStorageSync?: (key: string) => unknown;
  setStorageSync?: (key: string, value: string) => void;
  removeStorageSync?: (key: string) => void;
  request?: (options: WxRequestOptions) => void;
  login?: (options: {
    success?: (res: { code?: string }) => void;
    fail?: (err: { errMsg?: string }) => void;
  }) => void;
  createWebAudioContext?: () => WebAudioLikeContext;
  onAudioInterruptionEnd?: (cb: () => void) => void;
  getWindowInfo?: () => WxWindowInfoLike;
  getMenuButtonBoundingClientRect?: () => WxMenuButtonRectLike;
  createCanvas?: () => HTMLCanvasElement;
  createOffscreenCanvas?: (options: {
    type?: '2d';
    width: number;
    height: number;
  }) => HTMLCanvasElement;
  createImage?: () => HTMLImageElement;
  onShareAppMessage?: (cb: () => { title: string; query?: string }) => void;
  shareAppMessage?: (options: { title: string; query?: string }) => void;
  miniProgram?: {
    postMessage?: (payload: { data: Record<string, unknown> }) => void;
  };
}
