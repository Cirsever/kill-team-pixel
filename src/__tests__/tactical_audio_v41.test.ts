import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AMBIENT_STEM_IDS,
  AUDIO_ASSET_IDS,
  AUDIO_ASSET_URLS,
  AUDIO_PREFS_STORAGE_KEY,
  MAP_AMBIENT_STEM_BY_THEME,
  SOUNDSCAPE_MIX_TARGETS,
  resolveKillzoneAudioTheme,
  sfx,
  type AudioCueId,
  type CosmeticAudioKind,
  type CosmeticAudioPreset,
  type KillzoneAudioTheme,
  type SoundscapeMode,
} from '../engine/sfx';
import { platform, type WebAudioLikeContext, type WxGlobalLike } from '../platform';

interface MutableGlobalScope {
  window?: unknown;
  document?: unknown;
  navigator?: unknown;
  fetch?: unknown;
  wx?: WxGlobalLike;
  GameGlobal?: Record<string, unknown>;
  AudioContext?: unknown;
  webkitAudioContext?: unknown;
  __KT_STANDALONE_SINGLEFILE__?: boolean;
}

const savedGlobals: Record<string, PropertyDescriptor | undefined> = {};
const TRACKED_KEYS: Array<keyof MutableGlobalScope> = [
  'window',
  'document',
  'navigator',
  'fetch',
  'wx',
  'GameGlobal',
  'AudioContext',
  'webkitAudioContext',
  '__KT_STANDALONE_SINGLEFILE__',
];

function setGlobal<K extends keyof MutableGlobalScope>(
  key: K,
  value: MutableGlobalScope[K]
): void {
  Object.defineProperty(globalThis, key, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

function deleteGlobal<K extends keyof MutableGlobalScope>(key: K): void {
  if (key in globalThis) {
    Reflect.deleteProperty(globalThis, key);
  }
}

interface MockAudioParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
}

function createMockAudioParam(initial = 0): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    setValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    linearRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    exponentialRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    cancelScheduledValues: vi.fn(),
  };
  return param;
}

interface MockBufferSourceRecord {
  buffer: AudioBuffer | null;
  loop: boolean;
  playbackRate: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  connectedTarget: unknown;
}

interface MockGainRecord {
  gain: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockOscillatorRecord {
  type: OscillatorType;
  frequency: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

function createRichMockAudioContext() {
  const oscillators: MockOscillatorRecord[] = [];
  const gains: MockGainRecord[] = [];
  const bufferSources: MockBufferSourceRecord[] = [];
  const filters: Array<{ type: BiquadFilterType; frequency: MockAudioParam; Q: MockAudioParam }> = [];
  const panners: Array<{ pan: MockAudioParam }> = [];
  let compressorCount = 0;

  const ctx: WebAudioLikeContext & {
    _state: 'suspended' | 'running' | 'closed';
  } = {
    _state: 'running',
    currentTime: 1.0,
    sampleRate: 44100,
    get state() {
      return this._state;
    },
    destination: { connect: vi.fn(), disconnect: vi.fn() } as unknown as AudioNode,
    resume: vi.fn(async () => {
      ctx._state = 'running';
    }),
    createOscillator: vi.fn(() => {
      const osc: MockOscillatorRecord = {
        type: 'sine',
        frequency: createMockAudioParam(440),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc as unknown as OscillatorNode;
    }),
    createGain: vi.fn(() => {
      const g: MockGainRecord = {
        gain: createMockAudioParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(g);
      return g as unknown as GainNode;
    }),
    createBiquadFilter: vi.fn(() => {
      const f = {
        type: 'lowpass' as BiquadFilterType,
        frequency: createMockAudioParam(1000),
        Q: createMockAudioParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(f);
      return f as unknown as BiquadFilterNode;
    }),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const data = new Float32Array(Math.min(length, 128));
      return {
        numberOfChannels: channels,
        length: data.length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: () => data,
      } as unknown as AudioBuffer;
    }),
    createBufferSource: vi.fn(() => {
      const src: MockBufferSourceRecord = {
        buffer: null,
        loop: false,
        playbackRate: createMockAudioParam(1),
        connectedTarget: null,
        connect: vi.fn((target: unknown) => {
          src.connectedTarget = target;
        }),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      bufferSources.push(src);
      return src as unknown as AudioBufferSourceNode;
    }),
    createStereoPanner: vi.fn(() => {
      const p = {
        pan: createMockAudioParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      panners.push(p);
      return p as unknown as StereoPannerNode;
    }),
    createDynamicsCompressor: vi.fn(() => {
      compressorCount += 1;
      return {
        threshold: createMockAudioParam(-24),
        knee: createMockAudioParam(30),
        ratio: createMockAudioParam(12),
        attack: createMockAudioParam(0.003),
        release: createMockAudioParam(0.25),
        connect: vi.fn(),
        disconnect: vi.fn(),
      } as unknown as DynamicsCompressorNode;
    }),
    decodeAudioData: vi.fn(async (ab: ArrayBuffer) => {
      const tag = new Uint8Array(ab)[0] ?? 0;
      return {
        duration: 1.5,
        length: 66150,
        numberOfChannels: 2,
        sampleRate: 44100,
        _tag: tag,
      } as unknown as AudioBuffer;
    }),
  };

  return {
    ctx,
    oscillators,
    gains,
    bufferSources,
    filters,
    panners,
    getCompressorCount: () => compressorCount,
  };
}

function createMinimalMockAudioContext() {
  const oscStarts = vi.fn();
  const ctx: WebAudioLikeContext = {
    currentTime: 0,
    state: 'running',
    destination: {} as AudioNode,
    resume: vi.fn().mockResolvedValue(undefined),
    createOscillator: vi.fn(() => ({
      type: 'sine',
      frequency: { value: 440 },
      connect: vi.fn(),
      start: oscStarts,
      stop: vi.fn(),
    })) as unknown as () => OscillatorNode,
    createGain: vi.fn(() => ({
      gain: { value: 1 },
      connect: vi.fn(),
    })) as unknown as () => GainNode,
  };
  return { ctx, oscStarts };
}

function createAudioContextCtor(factory: () => WebAudioLikeContext) {
  return vi.fn(function MockAudioContext() {
    return factory();
  });
}

function setHttpsWebWindow(extra: Record<string, unknown> = {}): void {
  setGlobal('window', {
    location: {
      protocol: 'https:',
      hostname: 'cirsever.github.io',
      pathname: '/kill-team-pixel/',
      origin: 'https://cirsever.github.io',
      search: '',
      hash: '',
    },
    ...extra,
  });
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  for (const key of TRACKED_KEYS) {
    savedGlobals[key] = Object.getOwnPropertyDescriptor(globalThis, key);
  }
  deleteGlobal('wx');
  deleteGlobal('GameGlobal');
  deleteGlobal('__KT_STANDALONE_SINGLEFILE__');
  deleteGlobal('AudioContext');
  deleteGlobal('webkitAudioContext');
  platform.storage.clearMemoryFallback();
  platform.storage.removeItem(AUDIO_PREFS_STORAGE_KEY);
  platform.audio.resetAudioForTest();
  sfx.resetForTest(false);
});

afterEach(() => {
  vi.useRealTimers();
  sfx.resetForTest(false);
  platform.audio.resetAudioForTest();
  platform.storage.clearMemoryFallback();
  platform.storage.removeItem(AUDIO_PREFS_STORAGE_KEY);
  for (const key of TRACKED_KEYS) {
    const desc = savedGlobals[key];
    if (desc) {
      Object.defineProperty(globalThis, key, desc);
    } else {
      deleteGlobal(key);
    }
  }
  vi.restoreAllMocks();
});

describe('platform.audio v4.1 capabilities', () => {
  beforeEach(() => {
    // Isolate platformAudio unit tests from sfx's module-level onContextReady subscriber
    platform.audio.resetAudioForTest();
  });

  it('canLoadExternalAudio() enforces offline/standalone/minigame guards and allows http/https web runtimes', () => {
    // 1. Node without window -> false
    deleteGlobal('window');
    setGlobal('fetch', vi.fn());
    expect(platform.audio.canLoadExternalAudio()).toBe(false);

    // 2. HTTPS web runtime (including GitHub Pages) -> true
    setHttpsWebWindow();
    expect(platform.audio.canLoadExternalAudio()).toBe(true);

    // 3. HTTP localhost runtime -> true
    setGlobal('window', {
      location: { protocol: 'http:', hostname: 'localhost', pathname: '/' },
    });
    expect(platform.audio.canLoadExternalAudio()).toBe(true);

    // 4. WeChat Mini-Program <web-view> over https -> true
    setGlobal('window', {
      location: {
        protocol: 'https:',
        hostname: 'game.example.com',
        search: '?wxEnv=miniprogram',
      },
    });
    expect(platform.env.detectPlatformKind()).toBe('wx_webview');
    expect(platform.audio.canLoadExternalAudio()).toBe(true);

    // 5. globalThis.__KT_STANDALONE_SINGLEFILE__ === true -> false
    setHttpsWebWindow();
    setGlobal('__KT_STANDALONE_SINGLEFILE__', true);
    expect(platform.audio.canLoadExternalAudio()).toBe(false);
    deleteGlobal('__KT_STANDALONE_SINGLEFILE__');

    // 6. window.__KT_STANDALONE_SINGLEFILE__ === true -> false
    setHttpsWebWindow({ __KT_STANDALONE_SINGLEFILE__: true });
    expect(platform.audio.canLoadExternalAudio()).toBe(false);

    // 7. file:// web_standalone -> false
    setGlobal('window', {
      location: { protocol: 'file:', pathname: '/kill-team-pixel-standalone.html' },
    });
    expect(platform.audio.canLoadExternalAudio()).toBe(false);

    // 8. wx_minigame -> false
    setHttpsWebWindow();
    setGlobal('wx', { getStorageSync: () => '' });
    setGlobal('GameGlobal', {});
    expect(platform.audio.canLoadExternalAudio()).toBe(false);
    deleteGlobal('wx');
    deleteGlobal('GameGlobal');

    // 9. Missing fetch -> false
    setHttpsWebWindow();
    deleteGlobal('fetch');
    expect(platform.audio.canLoadExternalAudio()).toBe(false);
  });

  it('loadAudioBuffer deduplicates concurrent requests, handles HTTP 404 & decode errors gracefully, and resets on resetAudioForTest()', async () => {
    setHttpsWebWindow();
    const { ctx } = createRichMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => ctx));

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('missing_404')) {
        return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      if (url.includes('corrupt')) {
        return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([99]).buffer };
      }
      if (url.includes('network_err')) {
        throw new Error('Network offline');
      }
      return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([42]).buffer };
    });
    setGlobal('fetch', fetchMock);

    // Deduplicate concurrent fetches for the same URL
    const [b1, b2] = await Promise.all([
      platform.audio.loadAudioBuffer('./audio/ui_tactical_tap.mp3'),
      platform.audio.loadAudioBuffer('./audio/ui_tactical_tap.mp3'),
    ]);
    expect(b1).not.toBeNull();
    expect(b1).toBe(b2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ctx.decodeAudioData).toHaveBeenCalledTimes(1);

    // HTTP 404 returns null without throwing
    const notFound = await platform.audio.loadAudioBuffer('./audio/missing_404.mp3');
    expect(notFound).toBeNull();

    // Network rejection returns null without throwing
    const netFail = await platform.audio.loadAudioBuffer('./audio/network_err.mp3');
    expect(netFail).toBeNull();

    // decodeAudioData failure returns null without throwing
    vi.mocked(ctx.decodeAudioData!).mockRejectedValueOnce(new Error('Invalid MP3 frame'));
    const badDecode = await platform.audio.loadAudioBuffer('./audio/corrupt.mp3');
    expect(badDecode).toBeNull();

    // Standalone flag blocks external fetch completely (0 calls)
    fetchMock.mockClear();
    setGlobal('__KT_STANDALONE_SINGLEFILE__', true);
    expect(await platform.audio.loadAudioBuffer('./audio/sfx_explosion.mp3')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(0);
    deleteGlobal('__KT_STANDALONE_SINGLEFILE__');

    // resetAudioForTest() clears cache so subsequent load re-fetches
    platform.audio.resetAudioForTest();
    fetchMock.mockClear();
    const b3 = await platform.audio.loadAudioBuffer('./audio/ui_tactical_tap.mp3');
    expect(b3).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not poison cache if loadAudioBuffer is called before AudioContext exists', async () => {
    setHttpsWebWindow();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([7]).buffer,
    }));
    setGlobal('fetch', fetchMock);

    // No AudioContext yet -> returns null with 0 fetch calls
    expect(await platform.audio.loadAudioBuffer('./audio/cue_turn_ready.mp3')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // Once AudioContext becomes available, retrying succeeds
    const { ctx } = createRichMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => ctx));
    const loaded = await platform.audio.loadAudioBuffer('./audio/cue_turn_ready.mp3');
    expect(loaded).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('notifies onContextReady subscribers when unlockOnFirstGesture fires', () => {
    const listeners = new Map<string, () => void>();
    setHttpsWebWindow({
      addEventListener: (event: string, fn: () => void) => {
        listeners.set(event, fn);
      },
    });
    const { ctx } = createRichMockAudioContext();
    ctx._state = 'suspended';
    setGlobal('AudioContext', createAudioContextCtor(() => ctx));

    const onReady = vi.fn();
    platform.audio.onContextReady(onReady);
    platform.audio.unlockOnFirstGesture();
    expect(onReady).toHaveBeenCalledTimes(0);

    listeners.get('pointerdown')?.();
    expect(onReady).toHaveBeenCalledTimes(1);
  });
});

async function readAudioManifestJson(): Promise<string> {
  const fsSpec = 'node:fs';
  const pathSpec = 'node:path';
  const urlSpec = 'node:url';
  const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
    readFileSync: (filePath: string, encoding: string) => string;
  };
  const pathMod = (await import(/* @vite-ignore */ pathSpec)) as {
    dirname: (p: string) => string;
    resolve: (...p: string[]) => string;
  };
  const urlMod = (await import(/* @vite-ignore */ urlSpec)) as {
    fileURLToPath: (u: string) => string;
  };
  const dir = pathMod.dirname(urlMod.fileURLToPath(import.meta.url));
  return fsMod.readFileSync(pathMod.resolve(dir, '../../public/audio/manifest.json'), 'utf8');
}

describe('v4.1/v4.2 audio manifest & SFX engine', () => {
  it('maps all 28 stereo MP3 cues matching public/audio/manifest.json verbatim', async () => {
    const manifest = JSON.parse(await readAudioManifestJson()) as {
      totalCount: number;
      assets: Array<{ id: string; url: string }>;
    };

    expect(manifest.totalCount).toBe(28);
    expect(AUDIO_ASSET_IDS).toHaveLength(28);
    expect(AMBIENT_STEM_IDS).toEqual([
      'amb_lobby_terminal',
      'amb_killzone_base',
      'amb_map_gallowdark',
      'amb_map_fenris_rig',
      'amb_map_armageddon',
      'amb_combat_pulse',
    ]);

    for (const asset of manifest.assets) {
      expect(AUDIO_ASSET_IDS).toContain(asset.id as AudioCueId);
      expect(AUDIO_ASSET_URLS[asset.id as AudioCueId]).toBe(asset.url);
    }
  });

  it('persists sfxMuted and bgmMuted via platformStorage and synchronizes soundscape silencing/resumption', () => {
    const { ctx, oscillators } = createRichMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => ctx));

    expect(sfx.muted).toBe(false);
    expect(sfx.bgmMuted).toBe(false);

    // Activate lobby soundscape (uses procedural fallback bed in offline/Node env)
    sfx.setSoundscapeState('lobby');
    expect(sfx.getSoundscapeState()).toBe('lobby');
    expect(oscillators.length).toBeGreaterThanOrEqual(3);

    // Muting sfx persists & immediately silences active fallback oscillators
    sfx.muted = true;
    expect(sfx.muted).toBe(true);
    expect(
      platform.storage.getJson<{ sfxMuted: boolean; bgmMuted: boolean } | null>(
        AUDIO_PREFS_STORAGE_KEY,
        null
      )
    ).toEqual({ sfxMuted: true, bgmMuted: false });
    expect(oscillators[0].stop).toHaveBeenCalled();

    // Unmuting sfx resumes active soundscape automatically
    const oscCountBeforeResume = oscillators.length;
    sfx.muted = false;
    expect(oscillators.length).toBeGreaterThan(oscCountBeforeResume);

    // setBgmMuted(true) persists, fades out BGM, while still allowing SFX clicks
    sfx.setBgmMuted(true);
    expect(sfx.bgmMuted).toBe(true);
    expect(
      platform.storage.getJson<{ sfxMuted: boolean; bgmMuted: boolean } | null>(
        AUDIO_PREFS_STORAGE_KEY,
        null
      )
    ).toEqual({ sfxMuted: false, bgmMuted: true });

    const oscBeforeClick = oscillators.length;
    sfx.playClick();
    expect(oscillators.length).toBeGreaterThan(oscBeforeClick);

    // Reloading from storage restores persisted preferences
    sfx.resetForTest(true);
    expect(sfx.muted).toBe(false);
    expect(sfx.bgmMuted).toBe(true);
  });

  it('crossfades all 5 SoundscapeMode states across procedural fallback and decoded sample stems', async () => {
    vi.useFakeTimers();
    setHttpsWebWindow();
    const { ctx, bufferSources, oscillators, getCompressorCount } = createRichMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => ctx));

    let nextId = 1;
    vi.mocked(ctx.decodeAudioData!).mockImplementation(async (ab: ArrayBuffer) => {
      const code = new Uint8Array(ab)[0];
      return {
        duration: 12,
        length: 529200,
        numberOfChannels: 2,
        sampleRate: 44100,
        _code: code,
      } as unknown as AudioBuffer;
    });

    const fetchMock = vi.fn(async () => {
      const code = nextId++;
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([code]).buffer,
      };
    });
    setGlobal('fetch', fetchMock);

    // Start in lobby -> immediately engages procedural dark-ambient bed while MP3s decode
    sfx.setSoundscapeState('lobby');
    expect(getCompressorCount()).toBe(1);
    expect(oscillators.length).toBeGreaterThanOrEqual(3);

    // Wait for prewarmed 28 MP3 cues to finish fetching & decoding
    await flushMicrotasks();
    expect(fetchMock).toHaveBeenCalledTimes(28);

    // Sample lobby stem should now be running as a loop at gain 0.30
    const lobbyStem = bufferSources.find((s) => s.loop === true);
    expect(lobbyStem).toBeDefined();
    const lobbyGainNode = lobbyStem!.connectedTarget as MockGainRecord;
    expect(lobbyGainNode.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      SOUNDSCAPE_MIX_TARGETS.lobby.amb_lobby_terminal,
      expect.any(Number)
    );

    // Advance timers so faded-out procedural fallback bed stops cleanly
    vi.advanceTimersByTime(700);
    expect(oscillators[0].stop).toHaveBeenCalled();

    // Transition through all battle states and back to off
    const modes: SoundscapeMode[] = [
      'battle_deploy',
      'battle_firefight',
      'battle_duel_or_endgame',
      'off',
    ];
    for (const mode of modes) {
      sfx.setSoundscapeState(mode);
      expect(sfx.getSoundscapeState()).toBe(mode);
    }

    // Verify all 3 ambient stems were created as looped buffer sources and ramped to expected targets
    const loopedSources = bufferSources.filter((s) => s.loop);
    expect(loopedSources).toHaveLength(3);

    const allLinearTargets = loopedSources.flatMap((s) => {
      const g = s.connectedTarget as MockGainRecord;
      return g.gain.linearRampToValueAtTime.mock.calls.map((c: unknown[]) => c[0]);
    });
    expect(allLinearTargets).toContain(0.3);
    expect(allLinearTargets).toContain(0.07);
    expect(allLinearTargets).toContain(0.26);
    expect(allLinearTargets).toContain(0.22);
    expect(allLinearTargets).toContain(0.18);
    expect(allLinearTargets).toContain(0.32);
    expect(allLinearTargets).toContain(0);

    // After transitioning to 'off' and waiting past fade, looped sources are stopped
    vi.advanceTimersByTime(700);
    for (const src of loopedSources) {
      expect(src.stop).toHaveBeenCalled();
    }
  });

  it('plays decoded sample buffers with pitch humanization and enforces 30ms per-cue anti-spam debounce', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-28T06:00:00.000Z'));
    setHttpsWebWindow();

    const { ctx, bufferSources } = createRichMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => ctx));
    setGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([1]).buffer,
      }))
    );

    sfx.prewarmAudioPack();
    await flushMicrotasks();

    // First click plays sample buffer with humanized playbackRate in [0.97, 1.03]
    sfx.playClick();
    expect(bufferSources).toHaveLength(1);
    const rate1 = bufferSources[0].playbackRate.value;
    expect(rate1).toBeGreaterThanOrEqual(0.97);
    expect(rate1).toBeLessThanOrEqual(1.03);

    // Immediate duplicate within 30ms is debounced
    vi.advanceTimersByTime(15);
    sfx.playClick();
    expect(bufferSources).toHaveLength(1);

    // Distinct cue within 30ms is NOT blocked by ui_tactical_tap debounce
    sfx.playTargetLock();
    expect(bufferSources).toHaveLength(2);

    // Same cue after >= 30ms plays again
    vi.advanceTimersByTime(20);
    sfx.playClick();
    expect(bufferSources).toHaveLength(3);

    // Urgent clock warning tick applies accelerated playbackRate (1.14)
    sfx.playClockWarningTick(true);
    expect(bufferSources).toHaveLength(4);
    expect(bufferSources[3].playbackRate.value).toBeCloseTo(1.14, 2);
  });

  it('executes all 21+ SFX/cue methods cleanly without throwing on minimal and rich WebAudio mocks', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-28T06:00:00.000Z'));

    const runFullSurface = () => {
      const step = () => vi.advanceTimersByTime(65);
      sfx.playClick();
      step();
      sfx.playDiceClatter(5);
      step();
      sfx.playCritChime();
      step();
      sfx.playMove();
      step();
      sfx.playShoot(false);
      step();
      sfx.playShoot(true);
      step();
      sfx.playSlash();
      step();
      sfx.playParry();
      step();
      sfx.playStormOrBuff();
      step();
      sfx.playExplosion();
      step();
      sfx.playStanceChange('conceal');
      step();
      sfx.playStanceChange('engage');
      step();
      sfx.playPhaseTransition();
      step();
      sfx.playTurnReady();
      step();
      sfx.playTargetLock();
      step();
      sfx.playObjectiveCapture();
      step();
      sfx.playClockWarningTick(false);
      step();
      sfx.playClockWarningTick(true);
      step();
      sfx.playHatchToggle();
      step();
      sfx.playClimbVantage();
      step();
      sfx.playRerollDie();
      step();
      sfx.playUnitDown();
      step();
      sfx.playSnapTick();
      step();

      const presets: CosmeticAudioPreset[] = [
        'standard',
        'plasma',
        'waaagh',
        'imperial',
        'soulfire',
      ];
      const kinds: CosmeticAudioKind[] = ['hit', 'crit', 'roll'];
      for (const preset of presets) {
        for (const kind of kinds) {
          sfx.playCosmeticAccent(preset, kind);
          step();
        }
      }
    };

    // 1. Ultra-minimal mock (only createOscillator + createGain, no optional WebAudio APIs)
    const { ctx: minimalCtx, oscStarts } = createMinimalMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => minimalCtx));

    expect(() => {
      sfx.setSoundscapeState('lobby');
      sfx.setMapAudioTheme('volkus');
      sfx.setSoundscapeState('battle_deploy');
      sfx.setMapAudioTheme('gallowdark');
      sfx.setSoundscapeState('battle_firefight');
      sfx.setMapAudioTheme('fenris_rig');
      sfx.setSoundscapeState('battle_duel_or_endgame');
      sfx.setMapAudioTheme('armageddon_3');
      runFullSurface();
      sfx.setSoundscapeState('off');
    }).not.toThrow();
    expect(oscStarts).toHaveBeenCalled();

    // 2. Rich offline WebAudio mock (exercises filtered noise + metallic partials + panner + compressor)
    platform.audio.resetAudioForTest();
    sfx.resetForTest(false);
    const { ctx: richCtx, oscillators, bufferSources, filters, panners } =
      createRichMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => richCtx));

    expect(() => runFullSurface()).not.toThrow();
    expect(oscillators.length).toBeGreaterThan(35);
    expect(bufferSources.length).toBeGreaterThan(14);
    expect(filters.length).toBeGreaterThan(14);
    expect(panners.length).toBeGreaterThan(5);
  });

  it('auto-starts pending lobby soundscape once unlockOnFirstGesture unlocks WebAudio', () => {
    const listeners = new Map<string, () => void>();
    setHttpsWebWindow({
      addEventListener: (event: string, fn: () => void) => {
        listeners.set(event, fn);
      },
    });
    // Simulate browser blocking AudioContext creation before gesture
    let unlocked = false;
    const { ctx, oscillators } = createRichMockAudioContext();
    setGlobal(
      'AudioContext',
      createAudioContextCtor(() => {
        if (!unlocked) {
          throw new Error('Autoplay blocked before gesture');
        }
        return ctx;
      })
    );

    platform.audio.unlockOnFirstGesture();
    sfx.setSoundscapeState('lobby');
    expect(sfx.getSoundscapeState()).toBe('lobby');
    expect(oscillators).toHaveLength(0);

    // User taps screen -> gesture unlocks AudioContext -> onContextReady brings up lobby ambience
    unlocked = true;
    listeners.get('pointerdown')?.();
    expect(oscillators.length).toBeGreaterThanOrEqual(3);
  });

  it('resolves KillzoneAudioTheme across Volkus, Gallowdark, Fenris Rig, and Armageddon 1–6 and crossfades active map ambient stems', async () => {
    // Pure theme resolver coverage
    expect(resolveKillzoneAudioTheme(undefined)).toBe('volkus');
    expect(resolveKillzoneAudioTheme(null)).toBe('volkus');
    expect(resolveKillzoneAudioTheme('')).toBe('volkus');
    expect(resolveKillzoneAudioTheme('volkus')).toBe('volkus');
    expect(resolveKillzoneAudioTheme('gallowdark')).toBe('gallowdark');
    expect(resolveKillzoneAudioTheme(' GALLOWDARK ')).toBe('gallowdark');
    expect(resolveKillzoneAudioTheme('fenris_rig')).toBe('fenris_rig');
    expect(resolveKillzoneAudioTheme('armageddon')).toBe('armageddon');
    for (const n of [2, 3, 4, 5, 6]) {
      expect(resolveKillzoneAudioTheme(`armageddon_${n}`)).toBe('armageddon');
    }
    expect(resolveKillzoneAudioTheme('unknown_sector')).toBe('volkus');

    // Stem routing & crossfade out of inactive map ambient stems
    setHttpsWebWindow();
    const { ctx, bufferSources } = createRichMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => ctx));

    const urlToCode = new Map<string, number>();
    const codeToId = new Map<number, AudioCueId>();
    AUDIO_ASSET_IDS.forEach((id, idx) => {
      const code = idx + 1;
      urlToCode.set(AUDIO_ASSET_URLS[id], code);
      codeToId.set(code, id);
    });

    vi.mocked(ctx.decodeAudioData!).mockImplementation(async (ab: ArrayBuffer) => {
      const code = new Uint8Array(ab)[0];
      return {
        duration: 13,
        length: 573300,
        numberOfChannels: 2,
        sampleRate: 44100,
        _cueId: codeToId.get(code),
      } as unknown as AudioBuffer;
    });

    setGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([urlToCode.get(url) ?? 0]).buffer,
      }))
    );

    sfx.prewarmAudioPack();
    await flushMicrotasks();

    const getStemSource = (stemId: AudioCueId) =>
      bufferSources.find(
        (s) => s.loop && (s.buffer as unknown as { _cueId?: AudioCueId })?._cueId === stemId
      );
    const getLastRampTarget = (stemId: AudioCueId): number | undefined => {
      const src = getStemSource(stemId);
      if (!src) return undefined;
      const g = src.connectedTarget as MockGainRecord;
      const calls = g.gain.linearRampToValueAtTime.mock.calls;
      return calls.length > 0 ? (calls[calls.length - 1][0] as number) : undefined;
    };

    // Start battle_firefight on default Volkus
    expect(sfx.getMapAudioTheme()).toBe('volkus');
    sfx.setSoundscapeState('battle_firefight');
    expect(getLastRampTarget('amb_killzone_base')).toBe(0.26);
    expect(getLastRampTarget('amb_combat_pulse')).toBe(0.22);
    expect(getStemSource('amb_map_gallowdark')).toBeUndefined();
    expect(getStemSource('amb_map_fenris_rig')).toBeUndefined();
    expect(getStemSource('amb_map_armageddon')).toBeUndefined();

    // Switch through Gallowdark -> Fenris Rig -> Armageddon 1..6 -> Volkus
    const transitions: Array<[string, KillzoneAudioTheme]> = [
      ['gallowdark', 'gallowdark'],
      ['fenris_rig', 'fenris_rig'],
      ['armageddon', 'armageddon'],
      ['armageddon_4', 'armageddon'],
      ['armageddon_6', 'armageddon'],
      ['volkus', 'volkus'],
    ];
    for (const [killzoneId, expectedTheme] of transitions) {
      sfx.setMapAudioTheme(killzoneId);
      expect(sfx.getMapAudioTheme()).toBe(expectedTheme);
      const activeStem = MAP_AMBIENT_STEM_BY_THEME[expectedTheme];
      expect(getLastRampTarget(activeStem)).toBe(0.26);
      expect(getLastRampTarget('amb_combat_pulse')).toBe(0.22);
      for (const theme of ['volkus', 'gallowdark', 'fenris_rig', 'armageddon'] as KillzoneAudioTheme[]) {
        const stem = MAP_AMBIENT_STEM_BY_THEME[theme];
        if (stem !== activeStem && getStemSource(stem)) {
          expect(getLastRampTarget(stem)).toBe(0);
        }
      }
    }

    // Switching back to lobby fades out active map & combat stems and brings up lobby terminal
    sfx.setSoundscapeState('lobby');
    expect(getLastRampTarget('amb_lobby_terminal')).toBe(0.3);
    expect(getLastRampTarget('amb_killzone_base')).toBe(0);
    expect(getLastRampTarget('amb_combat_pulse')).toBe(0);
  });

  it('differentiates offline procedural fallback bed frequency/filter profiles across all 4 KillzoneAudioThemes', () => {
    const { ctx, oscillators, filters } = createRichMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => ctx));

    sfx.setMapAudioTheme('volkus');
    sfx.setSoundscapeState('battle_firefight');
    expect(oscillators).toHaveLength(3);
    expect(filters).toHaveLength(1);

    const volkusFreq = oscillators[0].frequency.value;
    const volkusCutoff = filters[0].frequency.value;
    const volkusQ = filters[0].Q.value;
    expect(filters[0].type).toBe('lowpass');

    // Gallowdark: tighter metallic resonant drone
    sfx.setMapAudioTheme('gallowdark');
    expect(oscillators).toHaveLength(3); // Reuses existing fallback bed without spawning duplicates
    const gallowdarkFreq = oscillators[0].frequency.value;
    const gallowdarkQ = filters[0].Q.value;
    expect(filters[0].type).toBe('bandpass');
    expect(gallowdarkQ).toBeGreaterThan(volkusQ);
    expect(gallowdarkFreq).toBeGreaterThan(volkusFreq);

    // Fenris Rig: colder higher airy filter sweep
    sfx.setMapAudioTheme('fenris_rig');
    const fenrisFreq = oscillators[0].frequency.value;
    const fenrisCutoff = filters[0].frequency.value;
    expect(filters[0].type).toBe('lowpass');
    expect(fenrisFreq).toBeGreaterThan(gallowdarkFreq);
    expect(fenrisCutoff).toBeGreaterThan(volkusCutoff);

    // Armageddon: deeper furnace/artillery sub-drone
    sfx.setMapAudioTheme('armageddon_5');
    const armageddonFreq = oscillators[0].frequency.value;
    const armageddonCutoff = filters[0].frequency.value;
    expect(filters[0].type).toBe('lowpass');
    expect(armageddonFreq).toBeLessThan(volkusFreq);
    expect(armageddonCutoff).toBeLessThan(volkusCutoff);
  });

  it('plays all 5 v4.2 detail cues sample-first, supports minimal-mock DSP fallback, and enforces 60ms debounce on playSnapTick', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-28T06:00:00.000Z'));
    setHttpsWebWindow();

    const { ctx, bufferSources } = createRichMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => ctx));

    const urlToCode = new Map<string, number>();
    const codeToId = new Map<number, AudioCueId>();
    AUDIO_ASSET_IDS.forEach((id, idx) => {
      const code = idx + 1;
      urlToCode.set(AUDIO_ASSET_URLS[id], code);
      codeToId.set(code, id);
    });

    vi.mocked(ctx.decodeAudioData!).mockImplementation(async (ab: ArrayBuffer) => {
      const code = new Uint8Array(ab)[0];
      return {
        duration: 0.35,
        length: 15435,
        numberOfChannels: 2,
        sampleRate: 44100,
        _cueId: codeToId.get(code),
      } as unknown as AudioBuffer;
    });

    setGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([urlToCode.get(url) ?? 0]).buffer,
      }))
    );

    sfx.prewarmAudioPack();
    await flushMicrotasks();

    // Verify all 5 new cues play their exact decoded sample buffers
    const detailCalls: Array<[() => void, AudioCueId]> = [
      [() => sfx.playHatchToggle(), 'sfx_door_hatch'],
      [() => sfx.playClimbVantage(), 'sfx_climb_vantage'],
      [() => sfx.playRerollDie(), 'sfx_reroll_die'],
      [() => sfx.playUnitDown(), 'sfx_unit_down'],
      [() => sfx.playSnapTick(), 'sfx_snap_tick'],
    ];

    for (const [fn, expectedCueId] of detailCalls) {
      const before = bufferSources.length;
      fn();
      expect(bufferSources).toHaveLength(before + 1);
      const played = bufferSources[bufferSources.length - 1];
      expect((played.buffer as unknown as { _cueId?: AudioCueId })?._cueId).toBe(expectedCueId);
      vi.advanceTimersByTime(70);
    }

    // Verify 60ms anti-spam debounce on playSnapTick in sample-first mode
    const beforeSnap = bufferSources.length;
    sfx.playSnapTick();
    expect(bufferSources).toHaveLength(beforeSnap + 1);

    vi.advanceTimersByTime(35); // > 30ms default, still < 60ms snap debounce -> MUST be debounced
    sfx.playSnapTick();
    expect(bufferSources).toHaveLength(beforeSnap + 1);

    vi.advanceTimersByTime(24); // total 59ms -> still debounced
    sfx.playSnapTick();
    expect(bufferSources).toHaveLength(beforeSnap + 1);

    vi.advanceTimersByTime(1); // total 60ms -> fires cleanly again
    sfx.playSnapTick();
    expect(bufferSources).toHaveLength(beforeSnap + 2);

    // Verify minimal-mock DSP fallback + 60ms snap debounce offline (no decoded samples)
    deleteGlobal('window');
    platform.audio.resetAudioForTest();
    sfx.resetForTest(false);
    const { ctx: minimalCtx, oscStarts } = createMinimalMockAudioContext();
    setGlobal('AudioContext', createAudioContextCtor(() => minimalCtx));

    expect(() => {
      sfx.playHatchToggle();
      sfx.playClimbVantage();
      sfx.playRerollDie();
      sfx.playUnitDown();
    }).not.toThrow();
    const startsBeforeSnap = oscStarts.mock.calls.length;
    expect(startsBeforeSnap).toBeGreaterThan(0);

    sfx.playSnapTick();
    const startsAfterFirstSnap = oscStarts.mock.calls.length;
    expect(startsAfterFirstSnap).toBeGreaterThan(startsBeforeSnap);

    vi.advanceTimersByTime(50);
    sfx.playSnapTick();
    expect(oscStarts.mock.calls.length).toBe(startsAfterFirstSnap);

    vi.advanceTimersByTime(15);
    sfx.playSnapTick();
    expect(oscStarts.mock.calls.length).toBeGreaterThan(startsAfterFirstSnap);
  });
});
