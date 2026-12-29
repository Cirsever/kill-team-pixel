// Hybrid v4.2 Stereo Sample + Multi-Layer Acoustic WebAudio Soundscape Engine
// Strictly platform-agnostic (zero browser/DOM/WeChat globals or raw fetch/storage/AudioContext).
import { platformAudio, platformStorage, type WebAudioLikeContext } from '../platform';

export type CosmeticAudioPreset = 'standard' | 'plasma' | 'waaagh' | 'imperial' | 'soulfire';
export type CosmeticAudioKind = 'hit' | 'crit' | 'roll';

export type SoundscapeMode =
  | 'off'
  | 'lobby'
  | 'battle_deploy'
  | 'battle_firefight'
  | 'battle_duel_or_endgame';

export type KillzoneAudioTheme = 'volkus' | 'gallowdark' | 'fenris_rig' | 'armageddon';

export type AmbientStemId =
  | 'amb_lobby_terminal'
  | 'amb_killzone_base'
  | 'amb_map_gallowdark'
  | 'amb_map_fenris_rig'
  | 'amb_map_armageddon'
  | 'amb_combat_pulse';

export type AudioCueId =
  | AmbientStemId
  | 'cue_phase_tp'
  | 'cue_turn_ready'
  | 'cue_target_lock'
  | 'cue_objective_vp'
  | 'cue_clock_tick'
  | 'ui_tactical_tap'
  | 'sfx_stance_conceal'
  | 'sfx_stance_engage'
  | 'sfx_dice_clatter'
  | 'sfx_move_step'
  | 'sfx_ploy_activate'
  | 'sfx_door_hatch'
  | 'sfx_climb_vantage'
  | 'sfx_reroll_die'
  | 'sfx_unit_down'
  | 'sfx_snap_tick'
  | 'sfx_shoot_kinetic'
  | 'sfx_shoot_energy'
  | 'sfx_melee_slash'
  | 'sfx_melee_parry'
  | 'sfx_explosion'
  | 'sfx_crit_hit';

export const AUDIO_PREFS_STORAGE_KEY = 'kt_audio_prefs_v41';

export const AMBIENT_STEM_IDS: readonly AmbientStemId[] = [
  'amb_lobby_terminal',
  'amb_killzone_base',
  'amb_map_gallowdark',
  'amb_map_fenris_rig',
  'amb_map_armageddon',
  'amb_combat_pulse',
] as const;

export const AUDIO_ASSET_IDS: readonly AudioCueId[] = [
  ...AMBIENT_STEM_IDS,
  'cue_phase_tp',
  'cue_turn_ready',
  'cue_target_lock',
  'cue_objective_vp',
  'cue_clock_tick',
  'ui_tactical_tap',
  'sfx_stance_conceal',
  'sfx_stance_engage',
  'sfx_dice_clatter',
  'sfx_move_step',
  'sfx_ploy_activate',
  'sfx_door_hatch',
  'sfx_climb_vantage',
  'sfx_reroll_die',
  'sfx_unit_down',
  'sfx_snap_tick',
  'sfx_shoot_kinetic',
  'sfx_shoot_energy',
  'sfx_melee_slash',
  'sfx_melee_parry',
  'sfx_explosion',
  'sfx_crit_hit',
] as const;

export const AUDIO_ASSET_URLS: Readonly<Record<AudioCueId, string>> = Object.fromEntries(
  AUDIO_ASSET_IDS.map((id) => [id, `./audio/${id}.mp3`])
) as Readonly<Record<AudioCueId, string>>;

export const MAP_AMBIENT_STEM_BY_THEME: Readonly<Record<KillzoneAudioTheme, AmbientStemId>> = {
  volkus: 'amb_killzone_base',
  gallowdark: 'amb_map_gallowdark',
  fenris_rig: 'amb_map_fenris_rig',
  armageddon: 'amb_map_armageddon',
};

export function resolveKillzoneAudioTheme(killzoneId?: string | null): KillzoneAudioTheme {
  const id = (killzoneId ?? '').trim().toLowerCase();
  if (id === 'gallowdark') return 'gallowdark';
  if (id === 'fenris_rig') return 'fenris_rig';
  if (id.startsWith('armageddon')) return 'armageddon';
  return 'volkus';
}

const mix = (
  lobby: number,
  envGain: number,
  pulse: number,
  theme: KillzoneAudioTheme = 'volkus'
): Readonly<Record<AmbientStemId, number>> => ({
  amb_lobby_terminal: lobby,
  amb_killzone_base: theme === 'volkus' ? envGain : 0,
  amb_map_gallowdark: theme === 'gallowdark' ? envGain : 0,
  amb_map_fenris_rig: theme === 'fenris_rig' ? envGain : 0,
  amb_map_armageddon: theme === 'armageddon' ? envGain : 0,
  amb_combat_pulse: pulse,
});

export const SOUNDSCAPE_MIX_TARGETS: Readonly<
  Record<SoundscapeMode, Readonly<Record<AmbientStemId, number>>>
> = {
  off: mix(0, 0, 0),
  lobby: mix(0.3, 0, 0),
  battle_deploy: mix(0, 0.3, 0.07),
  battle_firefight: mix(0, 0.26, 0.22),
  battle_duel_or_endgame: mix(0, 0.18, 0.32),
};

function resolveSoundscapeMixTargets(
  mode: SoundscapeMode,
  theme: KillzoneAudioTheme
): Readonly<Record<AmbientStemId, number>> {
  const base = SOUNDSCAPE_MIX_TARGETS[mode];
  if (mode === 'off' || mode === 'lobby' || theme === 'volkus') return base;
  return mix(0, base.amb_killzone_base, base.amb_combat_pulse, theme);
}

// [droneHz, fifthHz, pulseHz, filterHz, gain]
const FALLBACK_BED_PARAMS: Readonly<
  Record<Exclude<SoundscapeMode, 'off'>, readonly [number, number, number, number, number]>
> = {
  lobby: [55, 82.41, 36.71, 240, 0.042],
  battle_deploy: [49, 73.42, 32.7, 280, 0.048],
  battle_firefight: [46.25, 69.3, 34.65, 340, 0.06],
  battle_duel_or_endgame: [43.65, 65.41, 38.89, 410, 0.072],
};

const DEFAULT_DEBOUNCE_MS = 30;
const SNAP_TICK_DEBOUNCE_MS = 60;
const CROSSFADE_SECONDS = 0.6;
const SIN: OscillatorType = 'sine';
const TRI: OscillatorType = 'triangle';
const SAW: OscillatorType = 'sawtooth';
const LP: BiquadFilterType = 'lowpass';
const BP: BiquadFilterType = 'bandpass';
const HP: BiquadFilterType = 'highpass';

// [droneMult, fifthMult, pulseMult, filterMult, filterQ, filterType]
const FALLBACK_THEME_PROFILES: Readonly<
  Record<KillzoneAudioTheme, readonly [number, number, number, number, number, BiquadFilterType]>
> = {
  volkus: [1, 1, 1, 1, 1.4, LP],
  gallowdark: [1.14, 1.07, 0.92, 0.85, 4.4, BP],
  fenris_rig: [1.26, 1.12, 1.18, 1.85, 2.2, LP],
  armageddon: [0.76, 0.96, 0.72, 0.62, 1.8, LP],
};

interface PersistedAudioPrefs {
  sfxMuted: boolean;
  bgmMuted: boolean;
}

// Tuple handles put [gainNode, currentGain] first so rampHandle works uniformly on both.
type GainHandle = [GainNode, number, ...unknown[]];
type ActiveStemTuple = [GainNode, number, AudioBufferSourceNode];
type FallbackBedTuple = [
  GainNode,
  number,
  OscillatorNode,
  OscillatorNode,
  OscillatorNode,
  BiquadFilterNode | null,
];

// ==================== MODULE-SCOPED ENGINE STATE ====================

let sfxMuted = false;
let bgmMutedState = false;
let soundscapeMode: SoundscapeMode = 'off';
let mapAudioTheme: KillzoneAudioTheme = 'volkus';

let boundCtx: WebAudioLikeContext | null = null;
let masterBus: GainNode | null = null;
let sfxBus: GainNode | null = null;
let bgmBus: GainNode | null = null;
let bgmBusGain = 0.88;
let noiseBuffer: AudioBuffer | null = null;

const loadedBuffers = new Map<AudioCueId, AudioBuffer>();
const loadingCues = new Set<AudioCueId>();
let prewarmedForCtx: WebAudioLikeContext | null = null;

const activeStems = new Map<AmbientStemId, ActiveStemTuple>();
let fallbackBed: FallbackBedTuple | null = null;
let bgmStopTimer: ReturnType<typeof setTimeout> | null = null;
let fallbackStopTimer: ReturnType<typeof setTimeout> | null = null;

const lastPlayMs = new Map<string, number>();

// ==================== SAFE WEBAUDIO PARAM HELPERS ====================

const isFn = (v: unknown): v is (...args: never[]) => unknown => typeof v === 'function';
const canPlayBgm = (): boolean => soundscapeMode !== 'off' && !sfxMuted && !bgmMutedState;

function safeOp(fn: () => void): void {
  try {
    fn();
  } catch {
    // Ignore unsupported mock WebAudio calls
  }
}

function cancelParam(param: AudioParam | undefined | null, atTime: number): void {
  if (param) safeOp(() => { if (isFn(param.cancelScheduledValues)) param.cancelScheduledValues(atTime); });
}

// mode: 0 = setValueAtTime, 1 = linearRamp, 2 = expRamp, 3 = immediate (cancel + set + .value)
function setParam(
  param: AudioParam | undefined | null,
  value: number,
  atTime: number,
  mode: 0 | 1 | 2 | 3 = 0
): void {
  if (!param) return;
  if (mode === 3) cancelParam(param, atTime);
  const v = mode === 2 ? Math.max(0.0001, value) : value;
  safeOp(() => {
    if (mode === 2 && isFn(param.exponentialRampToValueAtTime)) {
      param.exponentialRampToValueAtTime(v, atTime);
    } else if ((mode === 1 || mode === 2) && isFn(param.linearRampToValueAtTime)) {
      param.linearRampToValueAtTime(v, atTime);
    } else if ((mode === 0 || mode === 3) && isFn(param.setValueAtTime)) {
      param.setValueAtTime(v, atTime);
    } else if ('value' in param) {
      param.value = v;
    }
  });
  if (mode === 3) {
    safeOp(() => {
      if ('value' in param) param.value = value;
    });
  }
}

function mkGain(value: number, now: number): GainNode {
  const g = boundCtx!.createGain();
  setParam(g.gain, value, now, 3);
  return g;
}

function connect(src: AudioNode | undefined | null, dst: AudioNode | undefined | null): void {
  if (src && dst) safeOp(() => { if (isFn(src.connect)) src.connect(dst); });
}

function disconnect(node: AudioNode | undefined | null): void {
  if (node) safeOp(() => { if (isFn(node.disconnect)) node.disconnect(); });
}

function triggerNode(
  node: { start?: (when?: number) => void; stop?: (when?: number) => void } | undefined | null,
  isStop: boolean,
  when?: number
): void {
  if (!node) return;
  safeOp(() => {
    const fn = isStop ? node.stop : node.start;
    if (isFn(fn)) {
      if (when !== undefined) fn.call(node, when);
      else fn.call(node);
    }
  });
}

function clearTimer(id: ReturnType<typeof setTimeout> | null): null {
  if (id !== null) globalThis.clearTimeout(id);
  return null;
}

function scheduleAfter(sec: number, fn: () => void): ReturnType<typeof setTimeout> {
  return globalThis.setTimeout(fn, Math.round(sec * 1000) + 60);
}

// ==================== GRAPH, PREFS & CONTEXT MANAGEMENT ====================

function loadPersistedPrefs(): void {
  const saved = platformStorage.getJson<Partial<PersistedAudioPrefs>>(AUDIO_PREFS_STORAGE_KEY, {});
  sfxMuted = saved?.sfxMuted === true;
  bgmMutedState = saved?.bgmMuted === true;
}

function persistPrefs(): void {
  platformStorage.setJson(AUDIO_PREFS_STORAGE_KEY, { sfxMuted, bgmMuted: bgmMutedState });
}

function registerContextReadyHook(): void {
  platformAudio.onContextReady(() => {
    if (platformAudio.canLoadExternalAudio()) prewarmPack();
    if (canPlayBgm()) syncSoundscapeMixer();
  });
}

function clearTimers(): void {
  bgmStopTimer = clearTimer(bgmStopTimer);
  fallbackStopTimer = clearTimer(fallbackStopTimer);
}

function stopAllStemsImmediate(): void {
  for (const [gainNode, , source] of activeStems.values()) {
    triggerNode(source, true);
    disconnect(source);
    disconnect(gainNode);
  }
  activeStems.clear();
}

function stopFallbackBedImmediate(): void {
  if (!fallbackBed) return;
  for (let i = 2; i < 5; i += 1) triggerNode(fallbackBed[i] as OscillatorNode, true);
  disconnect(fallbackBed[0]);
  for (let i = 2; i < 6; i += 1) disconnect(fallbackBed[i] as AudioNode | null);
  fallbackBed = null;
}

function resetAudioResources(): void {
  clearTimers();
  stopAllStemsImmediate();
  stopFallbackBedImmediate();
  loadedBuffers.clear();
  loadingCues.clear();
  prewarmedForCtx = null;
  noiseBuffer = null;
}

function bindContextGraph(ctx: WebAudioLikeContext): void {
  if (boundCtx === ctx && sfxBus && bgmBus && masterBus) return;
  resetAudioResources();
  boundCtx = ctx;
  const now = ctx.currentTime ?? 0;

  const master = mkGain(0.94, now);
  let comp: DynamicsCompressorNode | null = null;
  if (isFn(ctx.createDynamicsCompressor)) {
    safeOp(() => {
      const c = ctx.createDynamicsCompressor!();
      setParam(c.threshold, -14, now);
      setParam(c.knee, 18, now);
      setParam(c.ratio, 4, now);
      setParam(c.attack, 0.004, now);
      setParam(c.release, 0.15, now);
      comp = c;
    });
  }

  if (comp) {
    connect(master, comp);
    connect(comp, ctx.destination);
  } else {
    connect(master, ctx.destination);
  }

  const nextSfxBus = mkGain(0.92, now);
  connect(nextSfxBus, master);

  const initialBgmGain = sfxMuted || bgmMutedState ? 0 : 0.88;
  const nextBgmBus = mkGain(initialBgmGain, now);
  connect(nextBgmBus, master);

  masterBus = master;
  sfxBus = nextSfxBus;
  bgmBus = nextBgmBus;
  bgmBusGain = initialBgmGain;
}

function getLiveCtx(): WebAudioLikeContext | null {
  const ctx = platformAudio.getContext();
  if (!ctx || ctx.state === 'closed') return null;
  bindContextGraph(ctx);
  return ctx;
}

function getCtx(forBgm = false): WebAudioLikeContext | null {
  if (sfxMuted || (forBgm && bgmMutedState)) return null;
  const ctx = getLiveCtx();
  if (!ctx) return null;
  if (!forBgm && ctx.state === 'suspended') {
    safeOp(() => {
      const res = ctx.resume();
      if (res && isFn(res.catch)) res.catch(() => {});
    });
  }
  return ctx;
}

function requestCueLoad(cueId: AudioCueId, ctx: WebAudioLikeContext): void {
  if (!platformAudio.canLoadExternalAudio() || loadedBuffers.has(cueId) || loadingCues.has(cueId)) {
    return;
  }
  loadingCues.add(cueId);
  void platformAudio.loadAudioBuffer(AUDIO_ASSET_URLS[cueId]).then((buffer) => {
    loadingCues.delete(cueId);
    if (!buffer || boundCtx !== ctx) return;
    loadedBuffers.set(cueId, buffer);
    if ((AMBIENT_STEM_IDS as readonly string[]).includes(cueId) && canPlayBgm()) {
      syncSoundscapeMixer();
    }
  });
}

function prewarmPack(): void {
  if (!platformAudio.canLoadExternalAudio()) return;
  const ctx = getLiveCtx();
  if (!ctx || prewarmedForCtx === ctx) return;
  prewarmedForCtx = ctx;
  for (const cueId of AUDIO_ASSET_IDS) requestCueLoad(cueId, ctx);
}

function shouldDebounce(key: string, windowMs = DEFAULT_DEBOUNCE_MS): boolean {
  const nowMs = Date.now();
  const prev = lastPlayMs.get(key);
  if (prev !== undefined && nowMs - prev < windowMs) return true;
  lastPlayMs.set(key, nowMs);
  return false;
}

// ==================== ADAPTIVE 4-STATE SOUNDSCAPE MIXER ====================

function rampGainSmooth(
  gainNode: GainNode,
  fromGain: number,
  toGain: number,
  now: number,
  fadeSec = CROSSFADE_SECONDS
): void {
  const param = gainNode.gain;
  if (!param) return;
  if (fadeSec <= 0) {
    setParam(param, toGain, now, 3);
    return;
  }
  cancelParam(param, now);
  setParam(param, fromGain, now, 0);
  setParam(param, toGain, now + fadeSec, 1);
}

function rampHandle(handle: GainHandle, toGain: number, now: number, fadeSec = CROSSFADE_SECONDS): void {
  rampGainSmooth(handle[0], handle[1], toGain, now, fadeSec);
  handle[1] = toGain;
}

function fadeAllBgmToZero(now: number, fadeSec: number): void {
  if (bgmBus) {
    rampGainSmooth(bgmBus, bgmBusGain, 0, now, fadeSec);
    bgmBusGain = 0;
  }
  for (const h of activeStems.values()) rampHandle(h, 0, now, fadeSec);
  if (fallbackBed) rampHandle(fallbackBed, 0, now, fadeSec);
}

function silenceSoundscapeImmediately(): void {
  clearTimers();
  fadeAllBgmToZero(boundCtx?.currentTime ?? 0, 0);
  stopAllStemsImmediate();
  stopFallbackBedImmediate();
}

function ensureStemHandle(stemId: AmbientStemId, buffer: AudioBuffer): ActiveStemTuple | null {
  const existing = activeStems.get(stemId);
  if (existing) return existing;
  const ctx = boundCtx!;
  if (!isFn(ctx.createBufferSource)) return null;

  const now = ctx.currentTime ?? 0;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;

  const gainNode = mkGain(0, now);
  connect(source, gainNode);
  connect(gainNode, bgmBus ?? ctx.destination);
  triggerNode(source, false, now);

  const handle: ActiveStemTuple = [gainNode, 0, source];
  activeStems.set(stemId, handle);
  return handle;
}

function ensureFallbackBed(mode: Exclude<SoundscapeMode, 'off'>): FallbackBedTuple {
  const ctx = boundCtx!;
  const cfg = FALLBACK_BED_PARAMS[mode];
  const prof = mode === 'lobby' ? FALLBACK_THEME_PROFILES.volkus : FALLBACK_THEME_PROFILES[mapAudioTheme];
  const freqs = [cfg[0] * prof[0], cfg[1] * prof[1], cfg[2] * prof[2]];
  const filterHz = cfg[3] * prof[3];
  const now = ctx.currentTime ?? 0;

  if (fallbackBed) {
    for (let i = 0; i < 3; i += 1) setParam((fallbackBed[i + 2] as OscillatorNode).frequency, freqs[i], now);
    const f = fallbackBed[5];
    if (f) {
      safeOp(() => { f.type = prof[5]; });
      setParam(f.frequency, filterHz, now + CROSSFADE_SECONDS, 1);
      setParam(f.Q, prof[4], now);
    }
    return fallbackBed;
  }

  const oscs: OscillatorNode[] = [];
  const gains: GainNode[] = [];
  const oscSpecs: readonly [OscillatorType, number][] = [
    [SIN, 0.58],
    [TRI, 0.24],
    [SIN, 0.28],
  ];
  for (let i = 0; i < 3; i += 1) {
    const osc = ctx.createOscillator();
    osc.type = oscSpecs[i][0];
    setParam(osc.frequency, freqs[i], now);
    const gain = mkGain(oscSpecs[i][1], now);
    connect(osc, gain);
    oscs.push(osc);
    gains.push(gain);
  }

  const masterBedGain = mkGain(0, now);
  let filter: BiquadFilterNode | null = null;
  if (isFn(ctx.createBiquadFilter)) {
    safeOp(() => {
      const f = ctx.createBiquadFilter!();
      f.type = prof[5];
      setParam(f.frequency, filterHz, now);
      setParam(f.Q, prof[4], now);
      filter = f;
    });
  }

  const sink: AudioNode = filter ?? masterBedGain;
  for (const gain of gains) connect(gain, sink);
  if (filter) connect(filter, masterBedGain);
  connect(masterBedGain, bgmBus ?? ctx.destination);
  for (const osc of oscs) triggerNode(osc, false, now);

  fallbackBed = [masterBedGain, 0, oscs[0], oscs[1], oscs[2], filter];
  return fallbackBed;
}

function syncSoundscapeMixer(): void {
  if (!canPlayBgm()) {
    if (sfxMuted) {
      silenceSoundscapeImmediately();
      return;
    }
    const fadeSec = bgmMutedState ? 0.35 : CROSSFADE_SECONDS;
    fadeAllBgmToZero(boundCtx?.currentTime ?? 0, fadeSec);
    bgmStopTimer = clearTimer(bgmStopTimer);
    bgmStopTimer = scheduleAfter(fadeSec, () => {
      bgmStopTimer = null;
      if (!canPlayBgm()) {
        stopAllStemsImmediate();
        stopFallbackBedImmediate();
      }
    });
    return;
  }

  bgmStopTimer = clearTimer(bgmStopTimer);

  const ctx = getCtx(true);
  if (!ctx) return;
  if (platformAudio.canLoadExternalAudio()) prewarmPack();

  const now = ctx.currentTime ?? 0;
  const activeMode = soundscapeMode as Exclude<SoundscapeMode, 'off'>;
  const targets = resolveSoundscapeMixTargets(activeMode, mapAudioTheme);

  if (bgmBus && bgmBusGain < 0.88) {
    rampGainSmooth(bgmBus, bgmBusGain, 0.88, now, 0.35);
    bgmBusGain = 0.88;
  }

  for (const stemId of AMBIENT_STEM_IDS) {
    const targetGain = targets[stemId];
    const buffer = loadedBuffers.get(stemId);
    const nextGain = targetGain > 0 && buffer ? targetGain : 0;
    const handle = nextGain > 0 && buffer ? ensureStemHandle(stemId, buffer) : activeStems.get(stemId);
    if (handle && Math.abs(handle[1] - nextGain) >= 0.0001) rampHandle(handle, nextGain, now);
  }

  const activeMapStem = MAP_AMBIENT_STEM_BY_THEME[mapAudioTheme];
  const hasSample =
    activeMode === 'lobby'
      ? loadedBuffers.has('amb_lobby_terminal')
      : loadedBuffers.has(activeMapStem) || loadedBuffers.has('amb_combat_pulse');

  if (!hasSample) {
    fallbackStopTimer = clearTimer(fallbackStopTimer);
    rampHandle(ensureFallbackBed(activeMode), FALLBACK_BED_PARAMS[activeMode][4], now);
  } else if (fallbackBed) {
    rampHandle(fallbackBed, 0, now);
    fallbackStopTimer = clearTimer(fallbackStopTimer);
    fallbackStopTimer = scheduleAfter(CROSSFADE_SECONDS, () => {
      fallbackStopTimer = null;
      if (fallbackBed && fallbackBed[1] <= 0.0001) stopFallbackBedImmediate();
    });
  }
}

// ==================== SAMPLE-FIRST PLAYBACK & ACOUSTIC DSP PRIMITIVES ====================

function routeNodeToSfx(node: AudioNode, pan: number | undefined, atTime: number): void {
  const ctx = boundCtx!;
  const dest = sfxBus ?? ctx.destination;
  if (pan && pan !== 0 && isFn(ctx.createStereoPanner)) {
    let panned = false;
    safeOp(() => {
      const panner = ctx.createStereoPanner!();
      setParam(panner.pan, Math.max(-0.85, Math.min(0.85, pan)), atTime);
      connect(node, panner);
      connect(panner, dest);
      panned = true;
    });
    if (panned) return;
  }
  connect(node, dest);
}

function runCue(
  cueId: AudioCueId,
  gain: number,
  fallback: (now: number) => void,
  humanizePitch = false,
  playbackRate = 1,
  debounceMs = DEFAULT_DEBOUNCE_MS
): void {
  const ctx = getCtx();
  if (!ctx || shouldDebounce(cueId, debounceMs)) return;
  const buffer = loadedBuffers.get(cueId);
  if (!buffer || !isFn(ctx.createBufferSource)) {
    requestCueLoad(cueId, ctx);
    fallback(ctx.currentTime);
    return;
  }
  const now = ctx.currentTime ?? 0;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  setParam(
    src.playbackRate,
    humanizePitch ? playbackRate * (0.97 + Math.random() * 0.06) : playbackRate,
    now
  );
  const gainNode = mkGain(gain, now);
  connect(src, gainNode);
  routeNodeToSfx(gainNode, 0, now);
  triggerNode(src, false, now);
}

function getOrCreateNoiseBuffer(): AudioBuffer | null {
  const ctx = boundCtx!;
  if (noiseBuffer) return noiseBuffer;
  if (!isFn(ctx.createBuffer)) return null;
  let result: AudioBuffer | null = null;
  safeOp(() => {
    const sr = ctx.sampleRate && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
    const buf = ctx.createBuffer!(1, Math.min(sr, 44100), sr);
    if (buf && isFn(buf.getChannelData)) {
      const data = buf.getChannelData(0);
      // Deterministic pink-tilted white noise for smooth tactile acoustics
      let seed = 0x51a7c3d9;
      let b0 = 0;
      for (let i = 0; i < data.length; i += 1) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const white = (seed / 0xffffffff) * 2 - 1;
        b0 = 0.72 * b0 + 0.28 * white;
        data[i] = 0.65 * white + 0.35 * b0;
      }
    }
    noiseBuffer = buf;
    result = buf;
  });
  return result;
}

function emitVoice(
  src: AudioNode & { start?: (when?: number) => void; stop?: (when?: number) => void },
  t0: number,
  dur: number,
  gain: number,
  atk: number,
  initGain: number,
  fType: BiquadFilterType | 0 | undefined,
  f0: number | undefined,
  f1: number | undefined,
  q: number,
  pan: number | undefined
): void {
  const ctx = boundCtx!;
  const gainNode = ctx.createGain();
  const attack = Math.min(atk, dur * 0.35);
  setParam(gainNode.gain, initGain, t0, 0);
  setParam(gainNode.gain, Math.max(0.002, gain), t0 + attack, 1);
  setParam(gainNode.gain, 0.0008, t0 + dur, 2);

  if (f0 && isFn(ctx.createBiquadFilter)) {
    const filter = ctx.createBiquadFilter();
    filter.type = fType || BP;
    setParam(filter.frequency, Math.max(40, f0), t0, 0);
    if (f1 !== undefined) setParam(filter.frequency, Math.max(40, f1), t0 + dur, 2);
    setParam(filter.Q, q, t0, 0);
    connect(src, filter);
    connect(filter, gainNode);
  } else {
    connect(src, gainNode);
  }

  routeNodeToSfx(gainNode, pan, t0);
  triggerNode(src, false, t0);
  triggerNode(src, true, t0 + dur + 0.015);
}

function noise(
  fType: BiquadFilterType,
  t0: number,
  dur: number,
  gain: number,
  f0: number,
  f1?: number,
  q = 1.4,
  pan = 0,
  atk = 0.003
): void {
  const ctx = boundCtx!;
  const noiseBuf = getOrCreateNoiseBuffer();
  if (!noiseBuf || !isFn(ctx.createBufferSource)) return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  emitVoice(src, t0, dur, gain, atk, 0.0005, fType, f0, f1, q, pan);
}

function tone(
  type: OscillatorType,
  t0: number,
  dur: number,
  f0: number,
  f1: number,
  gain: number,
  lin = 0,
  fType: BiquadFilterType | 0 = 0,
  fFreq = 0,
  fQ = 2,
  pan = 0,
  atk = 0.003
): void {
  const osc = boundCtx!.createOscillator();
  osc.type = type;
  setParam(osc.frequency, Math.max(20, f0), t0, 0);
  setParam(osc.frequency, Math.max(20, f1), t0 + dur, lin ? 1 : 2);
  emitVoice(osc, t0, dur, gain, atk, 0.0008, fType, fFreq, undefined, fQ, pan);
}

function metal(
  t0: number,
  dur: number,
  baseFreq: number,
  ratios: number[],
  gain: number,
  pan = 0
): void {
  const count = Math.max(1, ratios.length);
  const hpFreq = Math.max(300, baseFreq * 0.6);
  for (let i = 0; i < ratios.length; i += 1) {
    const freq = baseFreq * ratios[i];
    tone(
      i % 2 === 0 ? TRI : SIN,
      t0,
      dur * (1 - i * 0.12),
      freq,
      freq * 0.985,
      (gain / count) * (i === 0 ? 1.15 : 0.85),
      1,
      HP,
      hpFreq,
      0.9,
      pan,
      0.002
    );
  }
}

function playArp(
  now: number,
  freqs: number[],
  step: number,
  dur: number,
  mult: number,
  gain: number,
  typeFor: (i: number) => OscillatorType,
  atk = 0.003,
  fType: BiquadFilterType | 0 = 0,
  fFreq = 0,
  fQ = 2,
  gainStep = 0,
  panStep = 0
): void {
  for (let i = 0; i < freqs.length; i += 1) {
    const f = freqs[i];
    tone(
      typeFor(i),
      now + i * step,
      dur,
      f,
      f * mult,
      gain - i * gainStep,
      1,
      fType,
      fFreq,
      fQ,
      panStep ? (i - (freqs.length - 1) / 2) * panStep : 0,
      atk
    );
  }
}

// ==================== PUBLIC HYBRID TACTICAL SOUND ENGINE ====================

loadPersistedPrefs();
registerContextReadyHook();

export const sfx = {
  get muted(): boolean {
    return sfxMuted;
  },

  set muted(next: boolean) {
    sfxMuted = Boolean(next);
    persistPrefs();
    if (sfxMuted) silenceSoundscapeImmediately();
    else if (canPlayBgm()) syncSoundscapeMixer();
  },

  get bgmMuted(): boolean {
    return bgmMutedState;
  },

  setBgmMuted(next: boolean): void {
    bgmMutedState = Boolean(next);
    persistPrefs();
    syncSoundscapeMixer();
  },

  getSoundscapeState(): SoundscapeMode {
    return soundscapeMode;
  },

  setSoundscapeState(mode: SoundscapeMode): void {
    soundscapeMode = mode;
    syncSoundscapeMixer();
  },

  getMapAudioTheme(): KillzoneAudioTheme {
    return mapAudioTheme;
  },

  setMapAudioTheme(killzoneId?: string | null): void {
    const next = resolveKillzoneAudioTheme(killzoneId);
    if (next === mapAudioTheme) return;
    mapAudioTheme = next;
    if (canPlayBgm() && soundscapeMode !== 'lobby') syncSoundscapeMixer();
  },

  prewarmAudioPack(): void {
    prewarmPack();
  },

  resetForTest(reloadPrefs = true): void {
    resetAudioResources();
    boundCtx = null;
    masterBus = sfxBus = bgmBus = null;
    bgmBusGain = 0.88;
    lastPlayMs.clear();
    soundscapeMode = 'off';
    mapAudioTheme = 'volkus';
    if (reloadPrefs) loadPersistedPrefs();
    else sfxMuted = bgmMutedState = false;
    registerContextReadyHook();
  },

  playClick(): void {
    runCue('ui_tactical_tap', 0.56, (t0) => {
      noise(HP, t0, 0.018, 0.065, 2800, 4200, 1.2);
      tone(TRI, t0, 0.036, 690, 290, 0.065);
      tone(SIN, t0, 0.022, 1480, 1120, 0.032);
    }, true);
  },

  playDiceClatter(count = 4): void {
    runCue('sfx_dice_clatter', 0.78, (now) => {
      const bounces = Math.min(7, Math.max(3, Math.round(count) + 2));
      for (let i = 0; i < bounces; i += 1) {
        const t0 = now + i * 0.058 + (i % 2) * 0.009;
        const pan = ((i % 3) - 1) * 0.24;
        const cf = 1850 + ((i * 397) % 1350);
        noise(BP, t0, 0.024, 0.072 * (1 - i * 0.06), cf, cf * 0.78, 3.1, pan);
        tone(TRI, t0, 0.038, 420 + ((i * 151) % 320), 165, 0.064 * (1 - i * 0.05), 0, 0, 0, 2, pan);
      }
    }, true);
  },

  playCritChime(): void {
    runCue('sfx_crit_hit', 0.86, (now) => {
      tone(SIN, now, 0.14, 145, 46, 0.12);
      noise(BP, now, 0.09, 0.065, 2400, 4600, 2);
      playArp(now, [587.33, 880, 1174.66, 1760], 0.042, 0.17, 1.005, 0.065, (i) => (i % 2 ? SIN : TRI), 0.003, 0, 0, 2, 0.008, 0.18);
    });
  },

  playMove(): void {
    runCue('sfx_move_step', 0.72, (base) => {
      for (let i = 0; i < 2; i += 1) {
        const t0 = base + i * 0.105;
        const pan = i ? 0.14 : -0.14;
        tone(SIN, t0, 0.075, i ? 112 : 122, 52, 0.09, 0, 0, 0, 2, pan);
        noise(LP, t0, 0.068, 0.055, 780, 240, 1.1, pan);
      }
    }, true);
  },

  playShoot(isPlasma = false): void {
    runCue(isPlasma ? 'sfx_shoot_energy' : 'sfx_shoot_kinetic', 0.85, (now) => {
      if (isPlasma) {
        tone(SIN, now, 0.16, 190, 48, 0.11);
        tone(SAW, now, 0.21, 1220, 150, 0.085, 0, LP, 2600, 2.2);
        noise(BP, now + 0.008, 0.19, 0.08, 3600, 920, 2.4);
      } else {
        tone(SIN, now, 0.125, 165, 42, 0.13);
        noise(BP, now, 0.145, 0.115, 1950, 380, 1.5);
        metal(now + 0.042, 0.055, 1480, [1, 1.52], 0.05);
      }
    }, true);
  },

  playSlash(): void {
    runCue('sfx_melee_slash', 0.84, (now) => {
      noise(BP, now, 0.155, 0.1, 2550, 460, 1.8, -0.15);
      tone(SAW, now + 0.012, 0.13, 360, 88, 0.075, 0, LP, 1150, 1.6);
      metal(now + 0.025, 0.09, 1720, [1, 1.64, 2.31], 0.055, 0.16);
    }, true);
  },

  playParry(): void {
    runCue('sfx_melee_parry', 0.82, (now) => {
      metal(now, 0.18, 1080, [1, 1.49, 2.28, 3.12], 0.11);
      noise(HP, now, 0.048, 0.085, 3900, 2200, 1.4);
    }, true);
  },

  playStormOrBuff(): void {
    runCue('sfx_ploy_activate', 0.8, (now) => {
      noise(BP, now, 0.24, 0.055, 620, 1950, 2.2, 0, 0.04);
      playArp(now, [293.66, 440, 587.33], 0.04, 0.22, 1.12, 0.06, (i) => (i === 1 ? TRI : SIN), 0.015);
    });
  },

  playExplosion(): void {
    runCue('sfx_explosion', 0.92, (now) => {
      tone(SIN, now, 0.42, 128, 26, 0.16);
      noise(LP, now, 0.46, 0.145, 960, 110, 1.2);
      noise(BP, now, 0.048, 0.11, 2200, 780, 1.4);
    });
  },

  playStanceChange(order: 'conceal' | 'engage'): void {
    runCue(order === 'conceal' ? 'sfx_stance_conceal' : 'sfx_stance_engage', 0.76, (now) => {
      if (order === 'conceal') {
        noise(BP, now, 0.15, 0.075, 1850, 420, 1.9);
        tone(SIN, now, 0.14, 480, 230, 0.062);
      } else {
        metal(now, 0.055, 1420, [1, 1.54], 0.068);
        tone(TRI, now + 0.032, 0.11, 360, 640, 0.072, 1);
      }
    });
  },

  playPhaseTransition(): void {
    runCue('cue_phase_tp', 0.82, (now) => {
      tone(SIN, now, 0.44, 110, 98, 0.11, 1, 0, 0, 2, 0, 0.025);
      tone(TRI, now + 0.02, 0.4, 165, 147, 0.075, 1, LP, 860, 1.1, 0, 0.03);
      metal(now, 0.28, 330, [1, 1.5, 2.02], 0.055);
    });
  },

  playTurnReady(): void {
    runCue('cue_turn_ready', 0.78, (now) => {
      playArp(now, [587.33, 880], 0.068, 0.145, 1.008, 0.07, (i) => (i ? TRI : SIN), 0.004);
    });
  },

  playTargetLock(): void {
    runCue('cue_target_lock', 0.74, (now) => {
      playArp(now, [1320, 1760], 0.048, 0.048, 1.02, 0.058, () => SIN, 0.002);
      noise(HP, now, 0.03, 0.035, 4200);
    });
  },

  playObjectiveCapture(): void {
    runCue('cue_objective_vp', 0.84, (now) => {
      playArp(now, [440, 659.25, 880], 0.065, 0.24, 1, 0.072, (i) => (i === 2 ? SIN : TRI), 0.008, LP, 2400, 1);
    });
  },

  playClockWarningTick(urgent = false): void {
    runCue('cue_clock_tick', urgent ? 0.85 : 0.62, (now) => {
      const baseFreq = urgent ? 1280 : 880;
      noise(BP, now, 0.018, urgent ? 0.075 : 0.048, urgent ? 3800 : 2600, undefined, 3);
      tone(TRI, now, 0.035, baseFreq, baseFreq * 0.72, urgent ? 0.078 : 0.052);
      if (urgent) tone(SIN, now + 0.048, 0.032, baseFreq * 1.18, baseFreq * 0.9, 0.058);
    }, false, urgent ? 1.14 : 1);
  },

  playHatchToggle(): void {
    runCue('sfx_door_hatch', 0.78, (now) => {
      metal(now, 0.09, 620, [1, 1.47, 2.18], 0.085, -0.1);
      noise(BP, now + 0.025, 0.22, 0.075, 1650, 520, 2.4, 0.08, 0.015);
      tone(SIN, now + 0.14, 0.12, 135, 48, 0.095);
    }, true);
  },

  playClimbVantage(): void {
    runCue('sfx_climb_vantage', 0.74, (now) => {
      noise(BP, now, 0.11, 0.062, 680, 1420, 1.7, -0.12, 0.008);
      metal(now + 0.065, 0.065, 980, [1, 1.56], 0.055, 0.12);
      tone(TRI, now + 0.12, 0.11, 190, 310, 0.07, 1);
      tone(SIN, now + 0.18, 0.08, 128, 56, 0.085);
    }, true);
  },

  playRerollDie(): void {
    runCue('sfx_reroll_die', 0.76, (now) => {
      for (let i = 0; i < 3; i += 1) {
        const t0 = now + i * 0.048;
        const pan = (i - 1) * 0.22;
        noise(BP, t0, 0.022, 0.07 * (1 - i * 0.12), 2100 + i * 360, 1600, 3.2, pan);
        tone(TRI, t0, 0.032, 520 + i * 140, 240, 0.058, 0, 0, 0, 2, pan);
      }
      tone(SIN, now + 0.11, 0.09, 880, 1174.66, 0.046, 1);
    }, true);
  },

  playUnitDown(): void {
    runCue('sfx_unit_down', 0.88, (now) => {
      tone(SIN, now, 0.28, 142, 34, 0.14);
      noise(LP, now, 0.24, 0.1, 880, 140, 1.3);
      tone(SAW, now + 0.06, 0.34, 340, 82, 0.068, 0, LP, 920, 1.8);
      metal(now + 0.09, 0.16, 420, [1, 1.38, 1.92], 0.055, 0.1);
    });
  },

  playSnapTick(): void {
    runCue('sfx_snap_tick', 0.48, (now) => {
      noise(HP, now, 0.012, 0.052, 3600, 5200, 1.4);
      tone(SIN, now, 0.022, 1620, 1180, 0.045);
    }, true, 1, SNAP_TICK_DEBOUNCE_MS);
  },

  playCosmeticAccent(preset: CosmeticAudioPreset, kind: CosmeticAudioKind = 'hit'): void {
    const ctx = getCtx();
    if (!ctx || shouldDebounce(`cosmetic_${preset}_${kind}`)) return;
    const now = ctx.currentTime;
    const isRoll = kind === 'roll';
    const isCrit = kind === 'crit';

    if (preset === 'plasma') {
      if (isRoll) {
        tone(SAW, now, 0.075, 960, 1680, 0.052, 0, LP, 2800);
        tone(SIN, now + 0.045, 0.06, 1320, 1980, 0.042);
      } else if (isCrit) {
        tone(SAW, now, 0.19, 1640, 220, 0.08, 0, LP, 3200);
        tone(SIN, now + 0.03, 0.17, 2280, 640, 0.052);
      } else {
        tone(SAW, now, 0.14, 1240, 180, 0.072, 0, LP, 2600);
      }
      return;
    }

    if (preset === 'waaagh') {
      if (isRoll) {
        tone(SAW, now, 0.08, 190, 82, 0.072, 0, LP, 760);
        tone(TRI, now + 0.055, 0.07, 250, 95, 0.062);
      } else if (isCrit) {
        tone(SAW, now, 0.22, 175, 36, 0.095, 0, LP, 680);
        noise(BP, now, 0.14, 0.075, 920, 320);
      } else {
        tone(SAW, now, 0.16, 155, 42, 0.085, 0, LP, 740);
      }
      return;
    }

    if (preset === 'imperial') {
      if (isRoll) playArp(now, [880, 1174.66], 0.045, 0.09, 1.02, 0.058, () => TRI);
      else if (isCrit) playArp(now, [523.25, 659.25, 783.99, 1046.5], 0.032, 0.18, 0.99, 0.062, () => TRI);
      else metal(now, 0.12, 740, [1, 1.5], 0.068);
      return;
    }

    if (preset === 'soulfire') {
      if (isRoll) {
        tone(SIN, now, 0.11, 587, 440, 0.052, 0, BP, 720);
        tone(SIN, now + 0.035, 0.11, 596, 448, 0.044, 0, BP, 760);
      } else if (isCrit) {
        tone(TRI, now, 0.14, 440, 880, 0.068, 1, BP, 980);
        tone(SIN, now + 0.08, 0.2, 888, 330, 0.062, 0, BP, 680);
      } else {
        tone(TRI, now, 0.17, 520, 170, 0.068, 0, BP, 640);
      }
      return;
    }

    if (isRoll) tone(TRI, now, 0.055, 480, 220, 0.058);
    else if (isCrit) sfx.playCritChime();
    else tone(TRI, now, 0.09, 420, 140, 0.064);
  },
};
