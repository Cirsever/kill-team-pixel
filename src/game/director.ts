/**
 * Pure TypeScript 60fps Choreographed Action & Animation Director Queue.
 *
 * Diffs GameState transitions to drive smooth player/AI locomotion (eliminating 0ms teleports),
 * on-board weapon tracers/slashes, knockback recoil, floating damage popups, camera trauma cues,
 * and skippable phase sweep banners.
 *
 * Zero DOM, React, platform, or cosmetics dependencies — portable across Web Canvas and WeChat Mini-Game.
 */

import type {
  FloorLevel,
  GameState,
  OperativeInstance,
  TeamSide,
} from '../types/game';

export type ProjectileStyle = 'bolter' | 'plasma' | 'flame' | 'melta' | 'slash';

export interface LocomotionClip {
  kind: 'locomotion';
  id: string;
  opUid: string;
  side: TeamSide;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  fromFloor: FloorLevel;
  toFloor: FloorLevel;
  elapsedSec: number;
  durationSec: number;
}

export interface ProjectileClip {
  kind: 'projectile';
  id: string;
  attackerUid: string;
  defenderUid?: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  style: ProjectileStyle;
  isCrit: boolean;
  elapsedSec: number;
  durationSec: number;
}

export interface FloatingPopup {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  isCrit?: boolean;
  elapsedSec: number;
  durationSec: number;
}

export interface RecoilState {
  dx: number;
  dy: number;
  remainingSec: number;
  durationSec: number;
}

export interface PhaseBannerClip {
  title: string;
  subtitle: string;
  tone: 'blue' | 'red' | 'gold';
  elapsedSec: number;
  durationSec: number;
}

export interface DirectorCameraCue {
  x: number;
  y: number;
  zoom?: number;
  trauma?: number;
  hitStopSec?: number;
}

export interface DirectorState {
  locomotionClips: LocomotionClip[];
  projectileClips: ProjectileClip[];
  popups: FloatingPopup[];
  recoilsByOp: Record<string, RecoilState>;
  phaseBanner: PhaseBannerClip | null;
  cameraCue: DirectorCameraCue | null;
  nextId: number;
}

export interface CombatBurstParams {
  attackerUid: string;
  defenderUid?: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  weaponName?: string;
  isPlasma?: boolean;
  isMelee?: boolean;
  isCrit?: boolean;
  damageText?: string;
}

const LOCO_MIN_DIST_INCHES = 0.25;
const LOCO_MIN_DURATION_SEC = 0.28;
const LOCO_MAX_DURATION_SEC = 0.46;
const PROJECTILE_DURATION_SEC = 0.28;
const POPUP_DURATION_SEC = 0.85;
const RECOIL_DURATION_SEC = 0.22;
const BANNER_DURATION_SEC = 1.05;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function computeKnockbackRecoil(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  fallbackSide: TeamSide,
  isHeavy: boolean
): RecoilState {
  let vx = toX - fromX;
  let vy = toY - fromY;
  const len = Math.hypot(vx, vy);
  if (len > 0.001) {
    vx /= len;
    vy /= len;
  } else {
    vx = 0;
    vy = fallbackSide === 'enemy' ? -1 : 1;
  }
  const magnitude = isHeavy ? 0.34 : 0.22;
  return {
    dx: vx * magnitude,
    dy: vy * magnitude,
    remainingSec: RECOIL_DURATION_SEC,
    durationSec: RECOIL_DURATION_SEC,
  };
}

function inferBurstProjectileStyle(params: CombatBurstParams): ProjectileStyle {
  if (params.isMelee) return 'slash';
  if (params.isPlasma) return 'plasma';
  const name = params.weaponName ?? '';
  if (/热熔|melta/i.test(name)) return 'melta';
  if (/喷火|火焰|燃|burna|skorcha|incinerator|flame/i.test(name)) return 'flame';
  return 'bolter';
}

function mergeCameraCue(
  current: DirectorCameraCue | null,
  incoming: DirectorCameraCue
): DirectorCameraCue {
  if (!current) return incoming;
  return {
    x: incoming.x,
    y: incoming.y,
    zoom: incoming.zoom ?? current.zoom,
    trauma:
      incoming.trauma !== undefined || current.trauma !== undefined
        ? Math.max(current.trauma ?? 0, incoming.trauma ?? 0)
        : undefined,
    hitStopSec:
      incoming.hitStopSec !== undefined || current.hitStopSec !== undefined
        ? Math.max(current.hitStopSec ?? 0, incoming.hitStopSec ?? 0)
        : undefined,
  };
}

function findAttackerOriginForDamage(
  prev: GameState,
  next: GameState,
  victim: OperativeInstance
): { x: number; y: number } {
  const modalAttackerId =
    (prev.shootingModal?.defenderId === victim.uid ? prev.shootingModal.attackerId : null) ??
    (next.shootingModal?.defenderId === victim.uid ? next.shootingModal.attackerId : null) ??
    (prev.meleeModal?.defenderId === victim.uid ? prev.meleeModal.attackerId : null) ??
    (next.meleeModal?.defenderId === victim.uid ? next.meleeModal.attackerId : null) ??
    (prev.meleeModal?.attackerId === victim.uid ? prev.meleeModal.defenderId : null) ??
    (next.meleeModal?.attackerId === victim.uid ? next.meleeModal.defenderId : null);

  if (modalAttackerId) {
    const atk =
      next.operatives.find((o) => o.uid === modalAttackerId) ??
      prev.operatives.find((o) => o.uid === modalAttackerId);
    if (atk) return { x: atk.x, y: atk.y };
  }

  if (next.selectedOperativeId) {
    const sel = next.operatives.find((o) => o.uid === next.selectedOperativeId);
    if (sel && sel.side !== victim.side) {
      return { x: sel.x, y: sel.y };
    }
  }

  return { x: 11, y: 15 };
}

export function createInitialDirectorState(): DirectorState {
  return {
    locomotionClips: [],
    projectileClips: [],
    popups: [],
    recoilsByOp: {},
    phaseBanner: null,
    cameraCue: null,
    nextId: 1,
  };
}

export function ingestStateTransition(
  director: DirectorState,
  prev: GameState | null,
  next: GameState
): DirectorState {
  if (!prev) return director;

  let nextId = director.nextId;
  let locomotionClips = [...director.locomotionClips];
  const projectileClips = [...director.projectileClips];
  const popups = [...director.popups];
  const recoilsByOp: Record<string, RecoilState> = { ...director.recoilsByOp };
  let phaseBanner = director.phaseBanner;
  let cameraCue = director.cameraCue;

  const prevOpByUid = new Map<string, OperativeInstance>();
  for (const op of prev.operatives) {
    prevOpByUid.set(op.uid, op);
  }

  // 1. Locomotion diff (covers player moves, charges, dashes, and every AI move)
  for (const nextOp of next.operatives) {
    if (nextOp.hp <= 0 || nextOp.inReserve) continue;
    const prevOp = prevOpByUid.get(nextOp.uid);
    if (!prevOp || prevOp.hp <= 0 || prevOp.inReserve) continue;

    const dist = Math.hypot(nextOp.x - prevOp.x, nextOp.y - prevOp.y);
    if (dist > LOCO_MIN_DIST_INCHES) {
      const durationSec = clamp(
        LOCO_MIN_DURATION_SEC + dist * 0.024,
        LOCO_MIN_DURATION_SEC,
        LOCO_MAX_DURATION_SEC
      );
      locomotionClips = locomotionClips.filter((c) => c.opUid !== nextOp.uid);
      locomotionClips.push({
        kind: 'locomotion',
        id: `loco_${nextId++}`,
        opUid: nextOp.uid,
        side: nextOp.side,
        fromX: prevOp.x,
        fromY: prevOp.y,
        toX: nextOp.x,
        toY: nextOp.y,
        fromFloor: prevOp.elevation ?? 1,
        toFloor: nextOp.elevation ?? 1,
        elapsedSec: 0,
        durationSec,
      });

      if (next.activeTurnSide === 'enemy' || prevOp.side === 'enemy') {
        cameraCue = mergeCameraCue(cameraCue, {
          x: nextOp.x,
          y: nextOp.y,
          zoom: 1.18,
        });
      }
    }
  }

  // 2. HP decrease -> floating damage popup, knockback recoil, and trauma/hit-stop camera cue
  for (const nextOp of next.operatives) {
    const prevOp = prevOpByUid.get(nextOp.uid);
    if (!prevOp) continue;
    const delta = prevOp.hp - nextOp.hp;
    if (delta > 0) {
      const slain = nextOp.hp <= 0;
      const isHeavy = delta >= 5 || slain;
      popups.push({
        id: `pop_${nextId++}`,
        x: nextOp.x,
        y: nextOp.y,
        text: slain ? `💀 击破! -${delta}` : `-${delta}`,
        color: isHeavy ? '#ffd54f' : '#ff5252',
        isCrit: isHeavy,
        elapsedSec: 0,
        durationSec: POPUP_DURATION_SEC,
      });

      const origin = findAttackerOriginForDamage(prev, next, nextOp);
      recoilsByOp[nextOp.uid] = computeKnockbackRecoil(
        origin.x,
        origin.y,
        nextOp.x,
        nextOp.y,
        nextOp.side,
        isHeavy
      );

      cameraCue = mergeCameraCue(cameraCue, {
        x: nextOp.x,
        y: nextOp.y,
        trauma: isHeavy ? 0.55 : 0.3,
        hitStopSec: isHeavy ? 0.055 : 0.025,
      });
    }
  }

  // 3. Newly added combat effects (beam / slash / explosion) -> ProjectileClip
  const prevEffectIds = new Set(prev.effects.map((e) => e.id));
  for (const fx of next.effects) {
    if (prevEffectIds.has(fx.id)) continue;
    if (fx.type !== 'beam' && fx.type !== 'slash' && fx.type !== 'explosion') continue;

    const style: ProjectileStyle =
      fx.type === 'slash'
        ? 'slash'
        : fx.color === '#5ce1ff'
        ? 'plasma'
        : fx.type === 'explosion'
        ? 'flame'
        : 'bolter';

    const toX = fx.targetX ?? fx.x;
    const toY = fx.targetY ?? fx.y;

    let attackerUid = next.selectedOperativeId ?? 'unknown';
    let bestAtkDist = 1.6;
    let defenderUid: string | undefined;
    let bestDefDist = 1.6;
    for (const op of next.operatives) {
      if (op.inReserve) continue;
      const dAtk = Math.hypot(op.x - fx.x, op.y - fx.y);
      if (dAtk < bestAtkDist) {
        bestAtkDist = dAtk;
        attackerUid = op.uid;
      }
      const dDef = Math.hypot(op.x - toX, op.y - toY);
      if (dDef < bestDefDist && op.uid !== attackerUid) {
        bestDefDist = dDef;
        defenderUid = op.uid;
      }
    }

    projectileClips.push({
      kind: 'projectile',
      id: `proj_${nextId++}`,
      attackerUid,
      defenderUid,
      fromX: fx.x,
      fromY: fx.y,
      toX,
      toY,
      style,
      isCrit: fx.type === 'explosion' || fx.color === '#ffd54f',
      elapsedSec: 0,
      durationSec: PROJECTILE_DURATION_SEC,
    });
  }

  // 4. Phase / Turning Point / PvE turn handover banners
  if (prev.phase !== next.phase || prev.turningPoint !== next.turningPoint) {
    if (next.phase === 'firefight') {
      phaseBanner = {
        title: `第 ${next.turningPoint} 转折点 · 交火开启`,
        subtitle: next.activeTurnSide === 'player' ? '蓝方先手激活' : '红方先手激活',
        tone: next.activeTurnSide === 'player' ? 'blue' : 'red',
        elapsedSec: 0,
        durationSec: BANNER_DURATION_SEC,
      };
    } else if (next.phase === 'strategy') {
      phaseBanner = {
        title: `第 ${next.turningPoint} 转折点 · 策略阶段`,
        subtitle: '先攻投骰与战术团策部署',
        tone: 'gold',
        elapsedSec: 0,
        durationSec: BANNER_DURATION_SEC,
      };
    } else if (next.phase === 'battle_end') {
      phaseBanner = {
        title: '战役结算完成',
        subtitle:
          next.winner === 'player'
            ? '蓝方凯旋胜出'
            : next.winner === 'enemy'
            ? '红方夺取胜利'
            : '双方旗鼓相当',
        tone: 'gold',
        elapsedSec: 0,
        durationSec: BANNER_DURATION_SEC,
      };
    }
  } else if (
    prev.phase === 'firefight' &&
    next.phase === 'firefight' &&
    prev.activeTurnSide !== next.activeTurnSide &&
    next.mode === 'pve'
  ) {
    phaseBanner =
      next.activeTurnSide === 'enemy'
        ? {
            title: '敌方行动回合',
            subtitle: 'AI 指挥官战术推进',
            tone: 'red',
            elapsedSec: 0,
            durationSec: BANNER_DURATION_SEC,
          }
        : {
            title: '我方行动回合',
            subtitle: '点选特工直接调遣出击',
            tone: 'blue',
            elapsedSec: 0,
            durationSec: BANNER_DURATION_SEC,
          };
  }

  return {
    locomotionClips,
    projectileClips,
    popups,
    recoilsByOp,
    phaseBanner,
    cameraCue,
    nextId,
  };
}

export function enqueueCombatBurst(
  director: DirectorState,
  params: CombatBurstParams
): DirectorState {
  let nextId = director.nextId;
  const isCrit = Boolean(params.isCrit);
  const style = inferBurstProjectileStyle(params);

  const projectileClips: ProjectileClip[] = [
    ...director.projectileClips,
    {
      kind: 'projectile',
      id: `proj_${nextId++}`,
      attackerUid: params.attackerUid,
      defenderUid: params.defenderUid,
      fromX: params.fromX,
      fromY: params.fromY,
      toX: params.toX,
      toY: params.toY,
      style,
      isCrit,
      elapsedSec: 0,
      durationSec: PROJECTILE_DURATION_SEC,
    },
  ];

  const popups = params.damageText
    ? [
        ...director.popups,
        {
          id: `pop_${nextId++}`,
          x: params.toX,
          y: params.toY,
          text: params.damageText,
          color: isCrit ? '#ffd54f' : '#ff5252',
          isCrit,
          elapsedSec: 0,
          durationSec: POPUP_DURATION_SEC,
        },
      ]
    : director.popups;

  const recoilsByOp: Record<string, RecoilState> = { ...director.recoilsByOp };
  if (params.defenderUid) {
    recoilsByOp[params.defenderUid] = computeKnockbackRecoil(
      params.fromX,
      params.fromY,
      params.toX,
      params.toY,
      'enemy',
      isCrit
    );
  }

  const cameraCue = mergeCameraCue(director.cameraCue, {
    x: params.toX,
    y: params.toY,
    trauma: isCrit ? 0.55 : 0.28,
    hitStopSec: isCrit ? 0.055 : 0.025,
  });

  return {
    ...director,
    projectileClips,
    popups,
    recoilsByOp,
    cameraCue,
    nextId,
  };
}

export function consumeDirectorCameraCue(director: DirectorState): DirectorState {
  if (!director.cameraCue) return director;
  return {
    ...director,
    cameraCue: null,
  };
}

export function stepDirector(director: DirectorState, dtSec: number): DirectorState {
  const dt = clamp(dtSec, 0, 0.1);
  if (dt <= 0) return director;

  const locomotionClips: LocomotionClip[] = [];
  for (const clip of director.locomotionClips) {
    const nextElapsed = clip.elapsedSec + dt;
    if (nextElapsed < clip.durationSec) {
      locomotionClips.push({ ...clip, elapsedSec: nextElapsed });
    }
  }

  const projectileClips: ProjectileClip[] = [];
  for (const clip of director.projectileClips) {
    const nextElapsed = clip.elapsedSec + dt;
    if (nextElapsed < clip.durationSec) {
      projectileClips.push({ ...clip, elapsedSec: nextElapsed });
    }
  }

  const popups: FloatingPopup[] = [];
  for (const pop of director.popups) {
    const nextElapsed = pop.elapsedSec + dt;
    if (nextElapsed < pop.durationSec) {
      popups.push({ ...pop, elapsedSec: nextElapsed });
    }
  }

  const recoilsByOp: Record<string, RecoilState> = {};
  for (const [uid, rec] of Object.entries(director.recoilsByOp)) {
    const nextRemaining = rec.remainingSec - dt;
    if (nextRemaining > 0) {
      recoilsByOp[uid] = { ...rec, remainingSec: nextRemaining };
    }
  }

  const phaseBanner =
    director.phaseBanner && director.phaseBanner.elapsedSec + dt < director.phaseBanner.durationSec
      ? { ...director.phaseBanner, elapsedSec: director.phaseBanner.elapsedSec + dt }
      : null;

  return {
    ...director,
    locomotionClips,
    projectileClips,
    popups,
    recoilsByOp,
    phaseBanner,
    cameraCue: null,
  };
}

export function getInterpolatedOperativePose(
  director: DirectorState,
  op: OperativeInstance
): {
  x: number;
  y: number;
  hopOffsetPx: number;
  recoilX: number;
  recoilY: number;
  isWalking: boolean;
} {
  const rec = director.recoilsByOp[op.uid];
  const recFactor =
    rec && rec.durationSec > 0 ? clamp(rec.remainingSec / rec.durationSec, 0, 1) : 0;
  const recoilX = rec ? rec.dx * recFactor : 0;
  const recoilY = rec ? rec.dy * recFactor : 0;

  const loco = director.locomotionClips.find((c) => c.opUid === op.uid);
  if (loco && loco.durationSec > 0) {
    const t = clamp(loco.elapsedSec / loco.durationSec, 0, 1);
    const eased = easeInOutCubic(t);
    const x = loco.fromX + (loco.toX - loco.fromX) * eased;
    const y = loco.fromY + (loco.toY - loco.fromY) * eased;
    const hopOffsetPx = Math.abs(Math.sin(t * Math.PI * 3)) * 5.5;
    return {
      x,
      y,
      hopOffsetPx,
      recoilX,
      recoilY,
      isWalking: true,
    };
  }

  return {
    x: op.x,
    y: op.y,
    hopOffsetPx: 0,
    recoilX,
    recoilY,
    isWalking: false,
  };
}

export function skipActiveDirectorClips(director: DirectorState): DirectorState {
  return {
    ...director,
    locomotionClips: [],
    projectileClips: [],
    recoilsByOp: {},
    phaseBanner: null,
    cameraCue: null,
  };
}

export function hasBlockingDirectorAnimation(director: DirectorState): boolean {
  return director.locomotionClips.length > 0 || director.projectileClips.length > 0;
}
