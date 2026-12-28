/**
 * Pure TypeScript Real-Time Sightline & Threat Exposure Telemetry Engine.
 *
 * Computes outgoing firing lanes and incoming enemy firing threats for any
 * candidate or current operative position on the Killzone board.
 *
 * Zero DOM, React, storage, platform, or cosmetics dependencies — strictly
 * compliant with INV-21 and WX-08 for Web and WeChat Mini-Game portability.
 */

import type {
  FloorLevel,
  GameState,
  OperativeInstance,
  OrderState,
  WeaponProfile,
} from '../types/game';
import {
  checkCoverBetween,
  evaluateShootingTarget,
  getBaseRadiusInches,
  isPointInContagion,
  isPointInStorm,
  isPointOnVantage,
  pointToRectDist,
  segmentIntersectsRect,
  segmentToPointDist,
} from '../engine/geometry';
import { canOperativeIgnoreHeavyMoveLimit } from '../engine/gameLogic';

export interface OutgoingShotLine {
  enemyUid: string;
  enemyName: string;
  enemyX: number;
  enemyY: number;
  inCover: boolean;
  obscured: boolean;
}

export interface IncomingThreatLine {
  enemyUid: string;
  enemyName: string;
  enemyX: number;
  enemyY: number;
  moverInCover: boolean;
  moverObscured: boolean;
}

export interface SpotThreatTelemetry {
  destX: number;
  destY: number;
  destFloor: FloorLevel;
  outgoingShots: OutgoingShotLine[];
  incomingThreats: IncomingThreatLine[];
  coverLabel: string;
}

function scoreRangedWeaponPriority(weapon: WeaponProfile): number {
  const rangeBonus = weapon.range === undefined ? 100 : weapon.range;
  const expectedDmg =
    weapon.attacks *
    (weapon.dmgNormal * 0.7 + weapon.dmgCrit * 0.3) *
    ((7 - weapon.hit) / 6);
  return rangeBonus * 10 + expectedDmg;
}

function pickPrimaryRangedWeapon(
  weapons: WeaponProfile[],
  preferredWeaponId?: string | null,
  requireSilent = false
): WeaponProfile | null {
  const candidates = weapons.filter(
    (w) => w.type === 'ranged' && (!requireSilent || w.rules.includes('silent'))
  );
  if (candidates.length === 0) return null;
  if (preferredWeaponId) {
    const preferred = candidates.find((w) => w.id === preferredWeaponId);
    if (preferred) return preferred;
  }
  let best = candidates[0];
  let bestScore = scoreRangedWeaponPriority(best);
  for (let i = 1; i < candidates.length; i += 1) {
    const sc = scoreRangedWeaponPriority(candidates[i]);
    if (sc > bestScore) {
      bestScore = sc;
      best = candidates[i];
    }
  }
  return best;
}

function canMoverFlipToEngage(mover: OperativeInstance): boolean {
  if (mover.order !== 'conceal') return false;
  if (mover.orderDeclaredThisActivation) return false;
  if (mover.activatedThisTurn || mover.isCounteracting) return false;
  if (mover.hasMovedThisActivation || mover.hasDashedThisActivation) return false;
  if (mover.shootCountThisActivation > 0 || mover.fightCountThisActivation > 0) {
    return false;
  }
  if ((mover.actionsPerformedThisTurn?.length ?? 0) > 0) return false;
  return mover.ap >= mover.maxAp;
}

function isSpotObscuredFromAnyEnemy(
  mover: OperativeInstance,
  enemies: OperativeInstance[],
  state: GameState
): boolean {
  const { killzone, zoneTokens } = state;
  if (mover.omnispexScanned) return false;

  const hasIntrinsicObscuring =
    mover.obscuredBuff ||
    mover.template.passives.some((p) => p.id === 'stealth_field') ||
    ((mover.template.sprite.startsWith('sw_') ||
      mover.template.sprite === 'fenrisian_wolf') &&
      isPointInStorm(mover.x, mover.y, mover.side, zoneTokens)) ||
    (mover.template.sprite.startsWith('pm_') &&
      isPointInContagion(mover.x, mover.y, zoneTokens, mover.side));

  if (hasIntrinsicObscuring) return true;

  // Standing inside smoke or an obscuring terrain zone
  for (const z of zoneTokens) {
    if (z.type === 'smoke' && Math.hypot(mover.x - z.x, mover.y - z.y) <= z.radius) {
      return true;
    }
  }
  for (const t of killzone.terrains) {
    if (
      t.trait === 'obscuring' &&
      pointToRectDist(mover.x, mover.y, t.x, t.y, t.width, t.height) <= 0.1
    ) {
      return true;
    }
  }

  for (const en of enemies) {
    for (const z of zoneTokens) {
      if (z.type === 'smoke') {
        if (segmentToPointDist(en.x, en.y, mover.x, mover.y, z.x, z.y) <= z.radius) {
          return true;
        }
      }
    }
    for (const t of killzone.terrains) {
      if (
        t.trait === 'obscuring' &&
        segmentIntersectsRect(en.x, en.y, mover.x, mover.y, t.x, t.y, t.width, t.height).hits
      ) {
        return true;
      }
    }
  }

  return false;
}

export function computeSpotThreatTelemetry(
  mover: OperativeInstance,
  destX: number,
  destY: number,
  destFloor: FloorLevel,
  state: GameState
): SpotThreatTelemetry {
  const virtualMover: OperativeInstance = {
    ...mover,
    x: destX,
    y: destY,
    elevation: destFloor,
  };

  let replacedMover = false;
  const virtualOps = state.operatives.map((o) => {
    if (o.uid === mover.uid) {
      replacedMover = true;
      return virtualMover;
    }
    return o;
  });
  if (!replacedMover) {
    virtualOps.push(virtualMover);
  }

  const livingEnemies = state.operatives.filter(
    (en) => en.hp > 0 && !en.inReserve && en.side !== mover.side
  );

  // 1. Outgoing firing lanes from (destX, destY, destFloor)
  const outgoingShots: OutgoingShotLine[] = [];
  const moverTeam = mover.side === 'player' ? state.player : state.enemy;
  const moverIgnoreHeavy = canOperativeIgnoreHeavyMoveLimit(mover, moverTeam);
  const canFlip = canMoverFlipToEngage(mover);
  const preferredWeaponId =
    state.selectedOperativeId === mover.uid ? state.selectedWeaponId : null;

  let outgoingWeapon: WeaponProfile | null = null;
  let outgoingOrder: OrderState = mover.order;

  if (mover.order === 'engage') {
    outgoingWeapon = pickPrimaryRangedWeapon(mover.template.weapons, preferredWeaponId, false);
  } else if (canFlip) {
    outgoingWeapon = pickPrimaryRangedWeapon(mover.template.weapons, preferredWeaponId, false);
    if (outgoingWeapon && !outgoingWeapon.rules.includes('silent')) {
      outgoingOrder = 'engage';
    }
  } else {
    // Concealed and can no longer flip this activation: only Silent weapons can shoot
    outgoingWeapon = pickPrimaryRangedWeapon(mover.template.weapons, preferredWeaponId, true);
    outgoingOrder = 'conceal';
  }

  if (outgoingWeapon) {
    const virtualShooter: OperativeInstance = {
      ...virtualMover,
      order: outgoingOrder,
    };
    const opsForOutgoing = virtualOps.map((o) =>
      o.uid === mover.uid ? virtualShooter : o
    );

    for (const en of livingEnemies) {
      const tp = evaluateShootingTarget(
        virtualShooter,
        en,
        outgoingWeapon,
        state.killzone,
        opsForOutgoing,
        state.zoneTokens,
        { ignoreHeavyMoveLimit: moverIgnoreHeavy }
      );
      if (tp.valid) {
        outgoingShots.push({
          enemyUid: en.uid,
          enemyName: en.template.shortName,
          enemyX: en.x,
          enemyY: en.y,
          inCover: tp.inCover,
          obscured: tp.obscured,
        });
      }
    }
  }

  // 2. Incoming enemy shooting threats targeting virtualMover at (destX, destY, destFloor)
  const incomingThreats: IncomingThreatLine[] = [];
  const enemyTeam = mover.side === 'player' ? state.enemy : state.player;

  for (const en of livingEnemies) {
    let enWep: WeaponProfile | null = null;
    let virtualEnemy: OperativeInstance = en;

    if (!en.activatedThisTurn) {
      // Unactivated enemy can declare Engage when activating this TP
      enWep = pickPrimaryRangedWeapon(en.template.weapons, null, false);
      virtualEnemy = {
        ...en,
        order: 'engage',
        hasMovedThisActivation: false,
        hasDashedThisActivation: false,
      };
    } else if (en.order === 'conceal') {
      // Activated enemy in Conceal cannot shoot this TP without a Silent weapon unless counteracting
      const silentWep = pickPrimaryRangedWeapon(en.template.weapons, null, true);
      if (silentWep) {
        enWep = silentWep;
      } else if (en.isCounteracting) {
        enWep = pickPrimaryRangedWeapon(en.template.weapons, null, false);
      } else {
        continue;
      }
    } else {
      // Activated enemy in Engage (could Counteract / Guard)
      enWep = pickPrimaryRangedWeapon(en.template.weapons, null, false);
    }

    if (!enWep) continue;

    const opsForIncoming = virtualOps.map((o) =>
      o.uid === en.uid ? virtualEnemy : o
    );
    const enemyIgnoreHeavy = canOperativeIgnoreHeavyMoveLimit(virtualEnemy, enemyTeam);

    const tp = evaluateShootingTarget(
      virtualEnemy,
      virtualMover,
      enWep,
      state.killzone,
      opsForIncoming,
      state.zoneTokens,
      { ignoreHeavyMoveLimit: enemyIgnoreHeavy }
    );
    if (tp.valid) {
      incomingThreats.push({
        enemyUid: en.uid,
        enemyName: en.template.shortName,
        enemyX: en.x,
        enemyY: en.y,
        moverInCover: tp.inCover,
        moverObscured: tp.obscured,
      });
    }
  }

  // 3. Concise zero-emoji tactical cover & exposure summary
  let coverLabel = '无掩护暴露';
  const onVantage2F =
    destFloor === 2 && isPointOnVantage(destX, destY, state.killzone);

  if (onVantage2F) {
    coverLabel = '2F制高';
  } else if (mover.order === 'conceal' && incomingThreats.length === 0) {
    coverLabel = '隐蔽安全';
  } else {
    let hasHeavyCover = false;
    let hasLightCover = false;
    let hasObscured = incomingThreats.some((t) => t.moverObscured);

    for (const en of livingEnemies) {
      const cov = checkCoverBetween(en.x, en.y, virtualMover, state.killzone);
      if (cov.coverType === 'heavy') {
        hasHeavyCover = true;
      } else if (cov.coverType === 'light') {
        hasLightCover = true;
      }
    }

    // Fallback to immediate cover proximity if no living enemies remain
    if (!hasHeavyCover && !hasLightCover && livingEnemies.length === 0) {
      const moverR = getBaseRadiusInches(mover.template.baseSize);
      for (const t of state.killzone.terrains) {
        if (t.trait !== 'heavy' && t.trait !== 'light') continue;
        const d = pointToRectDist(destX, destY, t.x, t.y, t.width, t.height) - moverR;
        if (d <= 1.05) {
          if (t.trait === 'heavy') hasHeavyCover = true;
          else hasLightCover = true;
        }
      }
    }

    if (!hasObscured) {
      hasObscured = isSpotObscuredFromAnyEnemy(virtualMover, livingEnemies, state);
    }

    if (hasHeavyCover) {
      coverLabel = '重掩护';
    } else if (hasLightCover) {
      coverLabel = '轻掩护';
    } else if (hasObscured) {
      coverLabel = '遮蔽';
    } else {
      coverLabel = '无掩护暴露';
    }
  }

  return {
    destX,
    destY,
    destFloor,
    outgoingShots,
    incomingThreats,
    coverLabel,
  };
}
