import type {
  BaseSize,
  BattlefieldZoneToken,
  EquipmentId,
  FloorLevel,
  HeavyRuleVariant,
  KillzoneMap,
  MovePreview,
  ObjectiveMarker,
  OperativeInstance,
  TeamSide,
  TargetingPreview,
  TerrainFeature,
  WeaponProfile,
} from '../types/game';

export function getBaseRadiusInches(baseSize: BaseSize): number {
  switch (baseSize) {
    case '25mm':
      return 0.5;
    case '28mm':
      return 0.55;
    case '32mm':
      return 0.63;
    case '40mm':
      return 0.79;
    case '60x35mm':
      return 0.82;
  }
}

export function distPoints(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export function edgeDistance(a: OperativeInstance, b: OperativeInstance): number {
  const cDist = distPoints(a.x, a.y, b.x, b.y);
  return Math.max(
    0,
    cDist - getBaseRadiusInches(a.template.baseSize) - getBaseRadiusInches(b.template.baseSize)
  );
}

export function pointToRectDist(
  px: number,
  py: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): number {
  const dx = Math.max(rx - px, 0, px - (rx + rw));
  const dy = Math.max(ry - py, 0, py - (ry + rh));
  return Math.hypot(dx, dy);
}

export function segmentToPointDist(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  px: number,
  py: number
): number {
  const abx = x2 - x1;
  const aby = y2 - y1;
  const lenSq = abx * abx + aby * aby;
  const proj =
    lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - x1) * abx + (py - y1) * aby) / lenSq)) : 0;
  return distPoints(x1 + proj * abx, y1 + proj * aby, px, py);
}

export function isPointInsideRect(
  px: number,
  py: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  padding = 0
): boolean {
  return (
    px >= rx - padding &&
    px <= rx + rw + padding &&
    py >= ry - padding &&
    py <= ry + rh + padding
  );
}

export function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): { hits: boolean; enterT: number; exitT: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;

  const checks: Array<[number, number]> = [
    [-dx, x1 - rx],
    [dx, rx + rw - x1],
    [-dy, y1 - ry],
    [dy, ry + rh - y1],
  ];

  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-8) {
      if (q < 0) return { hits: false, enterT: 0, exitT: 0 };
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return { hits: false, enterT: 0, exitT: 0 };
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return { hits: false, enterT: 0, exitT: 0 };
        if (r < t1) t1 = r;
      }
    }
  }
  return { hits: t0 <= t1, enterT: t0, exitT: t1 };
}

export function getVantageBuildingAt(
  x: number,
  y: number,
  killzone: KillzoneMap
): TerrainFeature | null {
  return (
    killzone.terrains.find(
      (t) =>
        t.trait === 'vantage' &&
        isPointInsideRect(x, y, t.x, t.y, t.width, t.height, -0.08)
    ) ?? null
  );
}

export function isPointOnVantage(x: number, y: number, killzone: KillzoneMap): boolean {
  return Boolean(getVantageBuildingAt(x, y, killzone));
}

/**
 * True when operative is on the 2F Upper Vantage Deck of a building.
 * If op.elevation === 1 inside a two-story building, they are on 1F Ground Interior (NOT on Vantage)!
 */
export function isOperativeOnVantage(
  op: OperativeInstance,
  killzone: KillzoneMap
): boolean {
  if (!isPointOnVantage(op.x, op.y, killzone)) return false;
  return op.elevation !== 1;
}

export function getOperativeFloor(
  op: OperativeInstance,
  killzone: KillzoneMap
): FloorLevel {
  return isOperativeOnVantage(op, killzone) ? 2 : 1;
}

export function describeUnderfootSpot(
  x: number,
  y: number,
  floor: FloorLevel,
  baseSize: BaseSize,
  killzone: KillzoneMap
): string {
  const parts: string[] = [];
  const bld = getVantageBuildingAt(x, y, killzone);
  if (bld) {
    parts.push(
      floor === 2
        ? `▲2F ${bld.floor2Name?.replace(/^2F\s*/, '') || `${bld.name}二层`}`
        : `🏠1F ${bld.floor1Name?.replace(/^1F\s*/, '') || `${bld.name}一层室内`}`
    );
  } else {
    parts.push('1F 地面层');
  }

  const r = getBaseRadiusInches(baseSize);
  const nearObj = killzone.objectives.find(
    (obj) => distPoints(x, y, obj.x, obj.y) - r <= 1.55
  );
  if (nearObj) {
    parts.push(`🚩控点[${nearObj.id}]`);
  }

  const nearCover = killzone.terrains.find(
    (t) =>
      (t.trait === 'heavy' || t.trait === 'light') &&
      pointToRectDist(x, y, t.x, t.y, t.width, t.height) - r <= 1.05
  );
  if (nearCover) {
    parts.push(nearCover.trait === 'heavy' ? '🧱重掩体旁' : '🛡️轻掩体旁');
  }

  return parts.join(' · ');
}

export function isPointInStorm(
  x: number,
  y: number,
  side: TeamSide,
  zoneTokens: BattlefieldZoneToken[]
): boolean {
  return zoneTokens.some(
    (z) => z.type === 'storm' && z.owner === side && distPoints(x, y, z.x, z.y) <= z.radius
  );
}

export function isPointInEnemyStorm(
  x: number,
  y: number,
  side: TeamSide,
  zoneTokens: BattlefieldZoneToken[]
): boolean {
  return zoneTokens.some(
    (z) => z.type === 'storm' && z.owner !== side && distPoints(x, y, z.x, z.y) <= z.radius
  );
}

export function isPointInContagion(
  x: number,
  y: number,
  zoneTokens: BattlefieldZoneToken[],
  owner?: TeamSide
): boolean {
  return zoneTokens.some(
    (z) =>
      z.type === 'contagion' &&
      (owner === undefined || z.owner === owner) &&
      distPoints(x, y, z.x, z.y) <= z.radius
  );
}

export function areOperativesOnSameFloor(
  a: OperativeInstance,
  b: OperativeInstance
): boolean {
  // When explicit elevation is set on either operative inside a building, 1F and 2F are vertically separated (>2" height)!
  if (a.elevation !== undefined || b.elevation !== undefined) {
    return (a.elevation ?? 1) === (b.elevation ?? 1);
  }
  return true;
}

export function getEnemiesInControlRange(
  op: OperativeInstance,
  allOperatives: OperativeInstance[]
): OperativeInstance[] {
  return allOperatives.filter(
    (other) =>
      other.hp > 0 &&
      !other.inReserve &&
      other.side !== op.side &&
      areOperativesOnSameFloor(op, other) &&
      edgeDistance(op, other) <= 1.05
  );
}

export function isTerrainImpassableForStand(t: TerrainFeature): boolean {
  if (t.trait === 'wall' || t.trait === 'heavy' || t.trait === 'light') return true;
  if (t.trait === 'door' && !t.isOpen) return true;
  return false;
}

export function isTerrainBlockingMoveSegment(t: TerrainFeature, canBreachWalls?: boolean): boolean {
  if (t.trait === 'door') return !t.isOpen;
  if (t.trait === 'wall' || t.trait === 'heavy') {
    return !canBreachWalls;
  }
  return false;
}

function terrainRectsOverlap(a: TerrainFeature, b: TerrainFeature): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function isValidStandingSpot(
  x: number,
  y: number,
  mover: OperativeInstance,
  killzone: KillzoneMap,
  allOperatives: OperativeInstance[],
  allowEngagementRange: boolean,
  destElevation?: FloorLevel
): { ok: boolean; reason?: string } {
  const r = getBaseRadiusInches(mover.template.baseSize);
  if (
    x < r + 0.1 ||
    x > killzone.boardWidth - r - 0.1 ||
    y < r + 0.1 ||
    y > killzone.boardHeight - r - 0.1
  ) {
    return { ok: false, reason: '超出杀戮区战场边缘' };
  }

  const targetFloor: FloorLevel =
    destElevation ?? (isPointOnVantage(x, y, killzone) ? mover.elevation ?? 2 : 1);
  const vantageAtSpot = targetFloor === 2 ? getVantageBuildingAt(x, y, killzone) : null;

  for (const t of killzone.terrains) {
    if (isTerrainImpassableForStand(t)) {
      // On 2F Vantage decks, overlapping 1F ruin wall stubs (e.g. Volkus) do not occupy the upper floor deck
      if (vantageAtSpot && t.trait === 'heavy' && terrainRectsOverlap(t, vantageAtSpot)) {
        continue;
      }
      const d = pointToRectDist(x, y, t.x, t.y, t.width, t.height);
      if (d < r * 0.68) {
        return { ok: false, reason: `不可停留在【${t.name}】障碍内部` };
      }
    }
  }

  for (const other of allOperatives) {
    if (other.uid === mover.uid || other.hp <= 0 || other.inReserve) continue;
    const otherFloor = getOperativeFloor(other, killzone);
    const otherR = getBaseRadiusInches(other.template.baseSize);
    const cDist = distPoints(x, y, other.x, other.y);
    if (cDist < r + otherR - 0.05) {
      return {
        ok: false,
        reason:
          otherFloor === targetFloor
            ? '同楼层底盘不可与其他特工重叠'
            : '上下楼层底盘不可重叠（请错开站位以便清晰区分）',
      };
    }
    // Operatives on 1F interior vs 2F upper roof are vertically separated (>2") and do not engage through the ceiling!
    if (otherFloor !== targetFloor) continue;

    if (!allowEngagementRange && other.side !== mover.side && cDist - r - otherR < 1.0) {
      return {
        ok: false,
        reason: '落点位于同层敌军 1" 控制范围内（近战需使用【冲锋】）',
      };
    }
  }

  return { ok: true };
}

function segmentClearForMove(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  mover: OperativeInstance,
  killzone: KillzoneMap,
  allOperatives: OperativeInstance[],
  allowEngagementAtEnd: boolean,
  isFallBack = false,
  destFloor?: FloorLevel
): boolean {
  const pad = getBaseRadiusInches(mover.template.baseSize) * 0.55;
  const startVantage =
    getOperativeFloor(mover, killzone) === 2 ? getVantageBuildingAt(ax, ay, killzone) : null;
  const endVantage =
    (destFloor ?? 1) === 2 ? getVantageBuildingAt(bx, by, killzone) : null;

  for (const t of killzone.terrains) {
    if (isTerrainBlockingMoveSegment(t, mover.template.canBreachWalls)) {
      if (
        t.trait === 'heavy' &&
        ((endVantage && terrainRectsOverlap(t, endVantage)) ||
          (startVantage && terrainRectsOverlap(t, startVantage)))
      ) {
        continue;
      }
      const hit = segmentIntersectsRect(
        ax,
        ay,
        bx,
        by,
        t.x - pad,
        t.y - pad,
        t.width + pad * 2,
        t.height + pad * 2
      );
      if (hit.hits) return false;
    }
  }

  if (!allowEngagementAtEnd) {
    const r = getBaseRadiusInches(mover.template.baseSize);
    const initiallyEngagedIds = new Set(
      isFallBack ? getEnemiesInControlRange(mover, allOperatives).map((e) => e.uid) : []
    );
    for (const other of allOperatives) {
      if (
        other.hp <= 0 ||
        other.inReserve ||
        other.side === mover.side ||
        !areOperativesOnSameFloor(mover, other)
      ) {
        continue;
      }
      // During Fall Back, allowed to leave initially engaged enemies' 1" control range!
      if (initiallyEngagedIds.has(other.uid)) continue;

      const minCenterDist = r + getBaseRadiusInches(other.template.baseSize) + 0.95;
      if (segmentToPointDist(ax, ay, bx, by, other.x, other.y) < minCenterDist) {
        return false;
      }
    }
  }
  return true;
}

function findSmartPath(
  startX: number,
  startY: number,
  destX: number,
  destY: number,
  mover: OperativeInstance,
  killzone: KillzoneMap,
  allOperatives: OperativeInstance[],
  allowEngagementAtEnd: boolean,
  isFallBack = false,
  destFloor?: FloorLevel
): Array<{ x: number; y: number }> | null {
  if (
    segmentClearForMove(
      startX,
      startY,
      destX,
      destY,
      mover,
      killzone,
      allOperatives,
      allowEngagementAtEnd,
      isFallBack,
      destFloor
    )
  ) {
    return [
      { x: startX, y: startY },
      { x: destX, y: destY },
    ];
  }

  const moverBaseR = getBaseRadiusInches(mover.template.baseSize);
  const r = moverBaseR * 0.85;
  const nodes: Array<{ x: number; y: number }> = [
    { x: startX, y: startY },
    { x: destX, y: destY },
  ];

  for (const t of killzone.terrains) {
    if (t.trait === 'door' && t.isOpen) {
      const cx = t.x + t.width / 2;
      const cy = t.y + t.height / 2;
      if (t.width > t.height) {
        nodes.push({ x: cx, y: t.y - r - 0.25 }, { x: cx, y: t.y + t.height + r + 0.25 });
      } else {
        nodes.push({ x: t.x - r - 0.25, y: cy }, { x: t.x + t.width + r + 0.25, y: cy });
      }
    } else if (isTerrainBlockingMoveSegment(t, mover.template.canBreachWalls)) {
      const off = r + 0.22;
      const corners = [
        { x: t.x - off, y: t.y - off },
        { x: t.x + t.width + off, y: t.y - off },
        { x: t.x - off, y: t.y + t.height + off },
        { x: t.x + t.width + off, y: t.y + t.height + off },
      ];
      for (const c of corners) {
        if (
          c.x > moverBaseR + 0.12 &&
          c.x < killzone.boardWidth - moverBaseR - 0.12 &&
          c.y > moverBaseR + 0.12 &&
          c.y < killzone.boardHeight - moverBaseR - 0.12
        ) {
          nodes.push(c);
        }
      }
    }
  }

  // Add octagonal waypoints around same-floor enemies' 1" control zones so paths smoothly skirt around bubbles
  if (!allowEngagementAtEnd) {
    const startFloor = getOperativeFloor(mover, killzone);
    const initiallyEngagedIds = new Set(
      isFallBack ? getEnemiesInControlRange(mover, allOperatives).map((e) => e.uid) : []
    );
    for (const other of allOperatives) {
      if (
        other.hp <= 0 ||
        other.inReserve ||
        other.side === mover.side ||
        initiallyEngagedIds.has(other.uid) ||
        getOperativeFloor(other, killzone) !== startFloor
      ) {
        continue;
      }
      const bubbleR = moverBaseR + getBaseRadiusInches(other.template.baseSize) + 1.06;
      for (let k = 0; k < 8; k++) {
        const ang = (k * Math.PI) / 4;
        const wx = other.x + Math.cos(ang) * bubbleR;
        const wy = other.y + Math.sin(ang) * bubbleR;
        if (
          wx > moverBaseR + 0.12 &&
          wx < killzone.boardWidth - moverBaseR - 0.12 &&
          wy > moverBaseR + 0.12 &&
          wy < killzone.boardHeight - moverBaseR - 0.12
        ) {
          nodes.push({ x: wx, y: wy });
        }
      }
    }
  }

  const n = nodes.length;
  const dist = new Array<number>(n).fill(Infinity);
  const prev = new Array<number>(n).fill(-1);
  const visited = new Array<boolean>(n).fill(false);
  dist[0] = 0;

  for (let iter = 0; iter < n; iter++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && dist[i] < best) {
        best = dist[i];
        u = i;
      }
    }
    if (u === -1 || u === 1) break;
    visited[u] = true;

    for (let v = 1; v < n; v++) {
      if (visited[v]) continue;
      const isFinalLeg = v === 1;
      if (
        segmentClearForMove(
          nodes[u].x,
          nodes[u].y,
          nodes[v].x,
          nodes[v].y,
          mover,
          killzone,
          allOperatives,
          isFinalLeg ? allowEngagementAtEnd : false,
          u === 0 && isFallBack,
          isFinalLeg ? destFloor : getOperativeFloor(mover, killzone)
        )
      ) {
        const w = distPoints(nodes[u].x, nodes[u].y, nodes[v].x, nodes[v].y);
        if (dist[u] + w < dist[v]) {
          dist[v] = dist[u] + w;
          prev[v] = u;
        }
      }
    }
  }

  if (!Number.isFinite(dist[1])) return null;

  const path: Array<{ x: number; y: number }> = [];
  let cur = 1;
  while (cur !== -1) {
    path.unshift(nodes[cur]);
    cur = prev[cur];
  }
  return path;
}

export function applySoftTacticalSnap(
  rawX: number,
  rawY: number,
  killzone: KillzoneMap
): { x: number; y: number } {
  let x = rawX;
  let y = rawY;
  for (const obj of killzone.objectives) {
    const d = distPoints(x, y, obj.x, obj.y);
    if (d > 1.62 && d < 1.85) {
      const ratio = 1.52 / d;
      x = obj.x + (x - obj.x) * ratio;
      y = obj.y + (y - obj.y) * ratio;
      break;
    }
  }
  return { x, y };
}

export function getEffectiveMoveStat(
  mover: OperativeInstance,
  ignoreInjuredPenalty = false
): number {
  const isLotd = mover.template.sprite.startsWith('lotd_');
  const injured = mover.hp < mover.maxHp / 2 && !isLotd && !ignoreInjuredPenalty;
  return injured ? Math.max(1, mover.template.move - 2) : mover.template.move;
}

export function getHeavyWeaponRuleType(weapon: WeaponProfile): HeavyRuleVariant | null {
  if (weapon.rules.includes('heavy')) return 'heavy';
  if (weapon.rules.includes('heavy_dash')) return 'heavy_dash';
  if (weapon.rules.includes('heavy_reposition')) return 'heavy_reposition';
  return null;
}

export function isHeavyWeaponBlockedByMove(
  shooter: OperativeInstance,
  weapon: WeaponProfile,
  ignoreHeavyMoveLimit = false
): { blocked: boolean; reason?: string; coachTip?: string } {
  if (ignoreHeavyMoveLimit) return { blocked: false };
  const heavyType = getHeavyWeaponRuleType(weapon);
  if (!heavyType) return { blocked: false };

  const turnActions = shooter.actionsPerformedThisTurn ?? [];
  const movedReposition =
    shooter.hasMovedThisActivation ||
    (Boolean(shooter.isCounteracting) &&
      (turnActions.includes('move') || turnActions.includes('fall_back')));
  const movedDash =
    shooter.hasDashedThisActivation ||
    (Boolean(shooter.isCounteracting) && turnActions.includes('dash'));
  const movedCharge =
    shooter.hasChargedThisTurn ||
    (Boolean(shooter.isCounteracting) && turnActions.includes('charge'));

  if (heavyType === 'heavy' && (movedReposition || movedDash || movedCharge)) {
    return {
      blocked: true,
      reason: shooter.isCounteracting
        ? '该武器具有「重型 Heavy」：本回合已执行过移动，反制窗口不可射击重型武器'
        : '该武器具有「重型 Heavy」：移动/冲刺/冲锋后本激活内无法射击',
      coachTip: '💡 桌面规则：「重型」武器不可与任何移动在同一激活/同回合反制中共用（除非开启无视重型限制团策）。',
    };
  }
  if (heavyType === 'heavy_dash' && (movedReposition || movedCharge)) {
    return {
      blocked: true,
      reason: shooter.isCounteracting
        ? '该武器具有「重型(仅冲刺)」：本回合已执行过常规移动/冲锋，反制窗口不可射击'
        : '该武器具有「重型(仅冲刺)」：常规移动后本激活内无法射击',
      coachTip: '💡 下次使用重型狙击枪时，请用 3"【冲刺 Dash】调整枪线再开火！',
    };
  }
  if (heavyType === 'heavy_reposition' && (movedDash || movedCharge || (Boolean(shooter.isCounteracting) && turnActions.includes('fall_back')))) {
    return {
      blocked: true,
      reason: shooter.isCounteracting
        ? '该武器具有「重型(仅常规移动)」：本回合已执行过冲刺/冲锋/撤退，反制窗口不可射击'
        : '该武器具有「重型(仅常规移动)」：冲刺或冲锋后本激活内无法射击',
      coachTip: '💡 该武器仅允许配合常规移动（Reposition）开火，不可与冲刺/冲锋共用！',
    };
  }

  return { blocked: false };
}

export function isMoveBlockedByHeavyShot(
  mover: OperativeInstance,
  mode: 'move' | 'dash' | 'fall_back' | 'charge',
  ignoreHeavyMoveLimit = false
): { blocked: boolean; reason?: string } {
  if (ignoreHeavyMoveLimit) return { blocked: false };
  const heavyShotRule: HeavyRuleVariant | null =
    mover.heavyShotRuleThisActivation ??
    (mover.hasShotHeavyThisActivation ? 'heavy_dash' : null);
  if (!heavyShotRule) return { blocked: false };

  if (heavyShotRule === 'heavy') {
    return {
      blocked: true,
      reason: '桌面规则：本激活已射击「重型 Heavy」武器，不可再执行任何移动/冲刺/冲锋！',
    };
  }
  if (heavyShotRule === 'heavy_dash' && mode !== 'dash') {
    return {
      blocked: true,
      reason: '桌面规则：本激活已射击「重型(仅冲刺)」武器，仅允许 3"【冲刺 Dash】，不可常规移动/冲锋/撤退！',
    };
  }
  if (heavyShotRule === 'heavy_reposition' && mode !== 'move') {
    return {
      blocked: true,
      reason: '桌面规则：本激活已射击「重型(仅常规移动)」武器，仅允许常规移动，不可冲刺/冲锋/撤退！',
    };
  }
  return { blocked: false };
}

export function computeFreeMovePreview(
  mover: OperativeInstance,
  rawDestX: number,
  rawDestY: number,
  mode: 'move' | 'dash' | 'fall_back' | 'charge',
  killzone: KillzoneMap,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[],
  extraMoveInches = 0,
  teamEquipment: EquipmentId[] = [],
  desiredFloor: FloorLevel = 2,
  ignoreInjuredPenalty = false,
  ignoreHeavyMoveLimit = false
): MovePreview {
  let destX = rawDestX;
  let destY = rawDestY;
  if (mode === 'charge') {
    const moverR = getBaseRadiusInches(mover.template.baseSize);
    for (const other of allOperatives) {
      if (other.hp <= 0 || other.inReserve || other.side === mover.side) continue;
      const otherFloor = getOperativeFloor(other, killzone);
      const bldUnderOther = getVantageBuildingAt(other.x, other.y, killzone);
      const otherR = getBaseRadiusInches(other.template.baseSize);
      const d = distPoints(destX, destY, other.x, other.y);
      const minContact = moverR + otherR + 0.12;
      if (d < minContact) {
        // When charging an enemy inside a 2-story building, automatically match the enemy's floor!
        const effectiveFloor = bldUnderOther ? otherFloor : 1;
        if (bldUnderOther && desiredFloor !== effectiveFloor) {
          desiredFloor = effectiveFloor;
        }
        const ang =
          d > 0.05
            ? Math.atan2(destY - other.y, destX - other.x)
            : Math.atan2(mover.y - other.y, mover.x - other.x);
        destX = other.x + Math.cos(ang) * minContact;
        destY = other.y + Math.sin(ang) * minContact;
        break;
      }
    }
  } else {
    const snapped = applySoftTacticalSnap(rawDestX, rawDestY, killzone);
    if (snapped.x !== rawDestX || snapped.y !== rawDestY) {
      const snapCheck = isValidStandingSpot(
        snapped.x,
        snapped.y,
        mover,
        killzone,
        allOperatives,
        false,
        desiredFloor
      );
      if (snapCheck.ok) {
        destX = snapped.x;
        destY = snapped.y;
      }
    }
  }

  const destBuilding = getVantageBuildingAt(destX, destY, killzone);
  const destElevation: FloorLevel = destBuilding ? desiredFloor : 1;
  const endOnVantage = Boolean(destBuilding) && destElevation === 2;
  const buildingNameAtDest = destBuilding
    ? destElevation === 2
      ? destBuilding.floor2Name || `${destBuilding.name} (2F▲)`
      : destBuilding.floor1Name || `${destBuilding.name} (1F)`
    : undefined;

  // KT3E Counteract move cap is 2.0"! Injured (<50% HP) reduces Move by -2" (not Dash).
  const effMove = getEffectiveMoveStat(mover, ignoreInjuredPenalty);
  const maxInches = mover.isCounteracting
    ? 2.0
    : mode === 'dash'
    ? 3 + extraMoveInches
    : mode === 'charge'
    ? effMove + 2 + extraMoveInches
    : effMove + extraMoveInches;

  const inStormAtStart = isPointInStorm(mover.x, mover.y, mover.side, zoneTokens);
  const inStormAtDest = isPointInStorm(destX, destY, mover.side, zoneTokens);

  if (mover.isCounteracting && (mover.actionsPerformedThisTurn ?? []).includes(mode)) {
    return {
      valid: false,
      destX,
      destY,
      destElevation,
      isTwoStoryBuildingAtDest: Boolean(destBuilding),
      buildingNameAtDest,
      waypoints: [
        { x: mover.x, y: mover.y },
        { x: destX, y: destY },
      ],
      totalInches: distPoints(mover.x, mover.y, destX, destY),
      climbPenaltyInches: 0,
      maxInches,
      inCoverFromEnemies: 0,
      onVantage: endOnVantage,
      inStorm: inStormAtDest,
      contestedObjectives: [],
      reasonIfInvalid: '桌面规则：【反制行动 Counteract】不可重复执行本回合激活时已执行过的同类行动！',
    };
  }

  const heavyMoveLock = isMoveBlockedByHeavyShot(mover, mode, ignoreHeavyMoveLimit);
  if (heavyMoveLock.blocked) {
    return {
      valid: false,
      destX,
      destY,
      destElevation,
      isTwoStoryBuildingAtDest: Boolean(destBuilding),
      buildingNameAtDest,
      waypoints: [
        { x: mover.x, y: mover.y },
        { x: destX, y: destY },
      ],
      totalInches: distPoints(mover.x, mover.y, destX, destY),
      climbPenaltyInches: 0,
      maxInches,
      inCoverFromEnemies: 0,
      onVantage: endOnVantage,
      inStorm: inStormAtDest,
      contestedObjectives: [],
      reasonIfInvalid: heavyMoveLock.reason,
    };
  }

  if (mode === 'charge' && mover.order === 'conceal') {
    const canConcealCharge =
      Boolean(mover.template.concealChargeAlways) ||
      (mover.template.sprite.startsWith('sw_') && (inStormAtStart || inStormAtDest)) ||
      (mover.template.templateId === 'ws_fenrisian_wolf' && (inStormAtStart || inStormAtDest));

    if (!canConcealCharge) {
      return {
        valid: false,
        destX,
        destY,
        destElevation,
        isTwoStoryBuildingAtDest: Boolean(destBuilding),
        buildingNameAtDest,
        waypoints: [
          { x: mover.x, y: mover.y },
          { x: destX, y: destY },
        ],
        totalInches: distPoints(mover.x, mover.y, destX, destY),
        climbPenaltyInches: 0,
        maxInches,
        inCoverFromEnemies: 0,
        onVantage: endOnVantage,
        inStorm: inStormAtDest,
        contestedObjectives: [],
        reasonIfInvalid:
          mover.template.sprite.startsWith('sw_') ||
          mover.template.templateId === 'ws_fenrisian_wolf'
            ? '【隐蔽】状态不可冲锋——除非起点或终点位于我方 6" 元素风暴圈内（或切换为【交战】）！'
            : '桌面规则：【隐蔽】命令下不可冲锋（请点击右下切换为【交战】）！',
      };
    }
  }

  const startEngaged = getEnemiesInControlRange(mover, allOperatives).length > 0;
  if (startEngaged && mode !== 'charge' && mode !== 'fall_back') {
    return {
      valid: false,
      destX,
      destY,
      destElevation,
      isTwoStoryBuildingAtDest: Boolean(destBuilding),
      buildingNameAtDest,
      waypoints: [
        { x: mover.x, y: mover.y },
        { x: destX, y: destY },
      ],
      totalInches: 0,
      climbPenaltyInches: 0,
      maxInches,
      inCoverFromEnemies: 0,
      onVantage: false,
      inStorm: inStormAtDest,
      contestedObjectives: [],
      reasonIfInvalid: '正被敌军 1" 近战锁定！请使用【近战】或点【交互 → 撤退 (2AP)】脱离！',
    };
  }

  const spotCheck = isValidStandingSpot(
    destX,
    destY,
    mover,
    killzone,
    allOperatives,
    mode === 'charge',
    destElevation
  );
  if (!spotCheck.ok) {
    return {
      valid: false,
      destX,
      destY,
      destElevation,
      isTwoStoryBuildingAtDest: Boolean(destBuilding),
      buildingNameAtDest,
      waypoints: [
        { x: mover.x, y: mover.y },
        { x: destX, y: destY },
      ],
      totalInches: distPoints(mover.x, mover.y, destX, destY),
      climbPenaltyInches: 0,
      maxInches,
      inCoverFromEnemies: 0,
      onVantage: endOnVantage,
      inStorm: inStormAtDest,
      contestedObjectives: [],
      reasonIfInvalid: spotCheck.reason,
    };
  }

  if (mode === 'charge') {
    const fakeMover: OperativeInstance = {
      ...mover,
      x: destX,
      y: destY,
      elevation: destElevation,
    };
    const engagedAtEnd = getEnemiesInControlRange(fakeMover, allOperatives);
    if (engagedAtEnd.length === 0) {
      return {
        valid: false,
        destX,
        destY,
        destElevation,
        isTwoStoryBuildingAtDest: Boolean(destBuilding),
        buildingNameAtDest,
        waypoints: [
          { x: mover.x, y: mover.y },
          { x: destX, y: destY },
        ],
        totalInches: distPoints(mover.x, mover.y, destX, destY),
        climbPenaltyInches: 0,
        maxInches,
        inCoverFromEnemies: 0,
        onVantage: endOnVantage,
        inStorm: inStormAtDest,
        contestedObjectives: [],
        reasonIfInvalid: '冲锋落点必须进入至少一名同楼层敌方特工的 1" 控制圈内！',
      };
    }
  }

  const path = findSmartPath(
    mover.x,
    mover.y,
    destX,
    destY,
    mover,
    killzone,
    allOperatives,
    mode === 'charge',
    mode === 'fall_back',
    destElevation
  );

  if (!path) {
    return {
      valid: false,
      destX,
      destY,
      destElevation,
      isTwoStoryBuildingAtDest: Boolean(destBuilding),
      buildingNameAtDest,
      waypoints: [
        { x: mover.x, y: mover.y },
        { x: destX, y: destY },
      ],
      totalInches: 99,
      climbPenaltyInches: 0,
      maxInches,
      inCoverFromEnemies: 0,
      onVantage: endOnVantage,
      inStorm: inStormAtDest,
      contestedObjectives: [],
      reasonIfInvalid: '路线被舱壁或重型障碍阻断（太空废船可消耗1AP打开舱门）',
    };
  }

  let horizontalDist = 0;
  let crossesLight = false;
  for (let i = 0; i < path.length - 1; i++) {
    horizontalDist += distPoints(path[i].x, path[i].y, path[i + 1].x, path[i + 1].y);
    for (const t of killzone.terrains) {
      if (t.trait === 'light') {
        if (
          segmentIntersectsRect(
            path[i].x,
            path[i].y,
            path[i + 1].x,
            path[i + 1].y,
            t.x,
            t.y,
            t.width,
            t.height
          ).hits
        ) {
          crossesLight = true;
        }
      }
    }
  }

  const startFloor = getOperativeFloor(mover, killzone);
  const hasClimbingGear =
    teamEquipment.includes('eq_climbing_rope') ||
    Boolean(mover.personalGearIds?.includes('ork_grapnel')) ||
    Boolean(mover.personalGearIds?.includes('adm_sicarian_greaves'));
  const hasOptimisedGait = mover.template.passives.some((p) => p.id === 'optimised_gait');

  if (mode === 'dash' && startFloor === 1 && destElevation === 2 && Boolean(destBuilding)) {
    return {
      valid: false,
      destX,
      destY,
      destElevation,
      isTwoStoryBuildingAtDest: Boolean(destBuilding),
      buildingNameAtDest,
      waypoints: path,
      totalInches: Math.round(horizontalDist * 10) / 10,
      climbPenaltyInches: 0,
      maxInches,
      inCoverFromEnemies: 0,
      onVantage: endOnVantage,
      inStorm: inStormAtDest,
      contestedObjectives: [],
      reasonIfInvalid: '桌面规则：【冲刺 Dash】禁止攀爬二层制高点（请改用【移动 Move】）！',
    };
  }

  let climbPenalty = 0;
  if (!hasClimbingGear) {
    // Climbing from 1F up to 2F Vantage costs +1.5" vertical distance; entering 1F costs 0"!
    if (startFloor === 1 && destElevation === 2 && Boolean(destBuilding)) {
      climbPenalty += hasOptimisedGait ? 0.5 : 1.5;
    }
    if (crossesLight) {
      climbPenalty += hasOptimisedGait ? 0.2 : 0.6;
    }
  }

  const totalInches = Math.round((horizontalDist + climbPenalty) * 10) / 10;
  const valid = totalInches <= maxInches + 0.05;

  const fakeAtDest: OperativeInstance = {
    ...mover,
    x: destX,
    y: destY,
    elevation: destElevation,
  };
  let coverCount = 0;
  for (const enemy of allOperatives) {
    if (enemy.hp <= 0 || enemy.side === mover.side) continue;
    const cov = checkCoverBetween(enemy.x, enemy.y, fakeAtDest, killzone);
    if (cov.inCover) coverCount++;
  }

  const r = getBaseRadiusInches(mover.template.baseSize);
  const contestedObjectives =
    destElevation === 1
      ? killzone.objectives
          .filter((obj) => distPoints(destX, destY, obj.x, obj.y) - r <= 1.5)
          .map((obj) => obj.id)
      : [];

  return {
    valid,
    destX,
    destY,
    destElevation,
    isTwoStoryBuildingAtDest: Boolean(destBuilding),
    buildingNameAtDest,
    waypoints: path,
    totalInches,
    climbPenaltyInches: climbPenalty,
    maxInches,
    inCoverFromEnemies: coverCount,
    onVantage: endOnVantage,
    inStorm: inStormAtDest,
    contestedObjectives,
    reasonIfInvalid: valid ? undefined : `超出最大距离 (${totalInches}" / ${maxInches}")`,
  };
}

function pushPointOutOfObstaclesAndBubbles(
  rawX: number,
  rawY: number,
  mover: OperativeInstance,
  killzone: KillzoneMap,
  allOperatives: OperativeInstance[],
  desiredFloor: FloorLevel
): { x: number; y: number } {
  const r = getBaseRadiusInches(mover.template.baseSize);
  const padBoard = r + 0.14;
  let x = Math.max(padBoard, Math.min(killzone.boardWidth - padBoard, rawX));
  let y = Math.max(padBoard, Math.min(killzone.boardHeight - padBoard, rawY));

  for (let pass = 0; pass < 2; pass++) {
    const vantageAtSpot = desiredFloor === 2 ? getVantageBuildingAt(x, y, killzone) : null;
    for (const t of killzone.terrains) {
      if (!isTerrainImpassableForStand(t)) continue;
      if (vantageAtSpot && t.trait === 'heavy' && terrainRectsOverlap(t, vantageAtSpot)) {
        continue;
      }
      const d = pointToRectDist(x, y, t.x, t.y, t.width, t.height);
      const minGap = r * 0.72;
      if (d < minGap) {
        const cx = Math.max(t.x, Math.min(x, t.x + t.width));
        const cy = Math.max(t.y, Math.min(y, t.y + t.height));
        const dx = x - cx;
        const dy = y - cy;
        const len = Math.hypot(dx, dy);
        if (len > 0.001) {
          x = cx + (dx / len) * (minGap + 0.04);
          y = cy + (dy / len) * (minGap + 0.04);
        } else {
          // Cursor deep inside terrain rect -> push out toward nearest edge
          const leftD = x - t.x;
          const rightD = t.x + t.width - x;
          const topD = y - t.y;
          const botD = t.y + t.height - y;
          const m = Math.min(leftD, rightD, topD, botD);
          if (m === leftD) x = t.x - minGap - 0.04;
          else if (m === rightD) x = t.x + t.width + minGap + 0.04;
          else if (m === topD) y = t.y - minGap - 0.04;
          else y = t.y + t.height + minGap + 0.04;
        }
      }
    }

    for (const other of allOperatives) {
      if (other.uid === mover.uid || other.hp <= 0 || other.inReserve) continue;
      const otherFloor = getOperativeFloor(other, killzone);
      const otherR = getBaseRadiusInches(other.template.baseSize);
      const minReq =
        other.side !== mover.side && otherFloor === desiredFloor
          ? r + otherR + 1.05
          : r + otherR + 0.04;
      const dx = x - other.x;
      const dy = y - other.y;
      const dist = Math.hypot(dx, dy);
      if (dist < minReq) {
        const pushAng =
          dist > 0.01 ? Math.atan2(dy, dx) : Math.atan2(mover.y - other.y, mover.x - other.x);
        x = other.x + Math.cos(pushAng) * minReq;
        y = other.y + Math.sin(pushAng) * minReq;
      }
    }

    x = Math.max(padBoard, Math.min(killzone.boardWidth - padBoard, x));
    y = Math.max(padBoard, Math.min(killzone.boardHeight - padBoard, y));
  }

  return { x, y };
}

export function resolveErgonomicMovePreview(
  mover: OperativeInstance,
  rawDestX: number,
  rawDestY: number,
  mode: 'move' | 'dash' | 'fall_back' | 'charge',
  killzone: KillzoneMap,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[],
  extraMoveInches = 0,
  teamEquipment: EquipmentId[] = [],
  desiredFloor: FloorLevel = 2,
  ignoreInjuredPenalty = false,
  ignoreHeavyMoveLimit = false
): MovePreview {
  // Dash on a 2-story building smoothly enters 1F instead of stalling on "Dash cannot climb 2F"
  const rawBuilding = getVantageBuildingAt(rawDestX, rawDestY, killzone);
  const startFloor = getOperativeFloor(mover, killzone);
  const effectiveFloor: FloorLevel =
    mode === 'dash' && startFloor === 1 && rawBuilding?.twoStory ? 1 : desiredFloor;

  const direct = computeFreeMovePreview(
    mover,
    rawDestX,
    rawDestY,
    mode,
    killzone,
    allOperatives,
    zoneTokens,
    extraMoveInches,
    teamEquipment,
    effectiveFloor,
    ignoreInjuredPenalty,
    ignoreHeavyMoveLimit
  );

  if (
    direct.valid ||
    mode === 'charge' ||
    mover.hp <= 0 ||
    (mover.isCounteracting && (mover.actionsPerformedThisTurn ?? []).includes(mode)) ||
    isMoveBlockedByHeavyShot(mover, mode, ignoreHeavyMoveLimit).blocked
  ) {
    return direct;
  }

  const startEngaged = getEnemiesInControlRange(mover, allOperatives).length > 0;
  if (startEngaged && mode !== 'fall_back') {
    return direct;
  }

  const tryFloors: FloorLevel[] =
    mode === 'dash' ||
    effectiveFloor === 1 ||
    (!rawBuilding?.twoStory && startFloor === 1)
      ? [1]
      : [effectiveFloor, 1];

  // Objective-center click assist: when clicking near an Objective marker whose exact center is
  // slightly over-range (e.g. light-cover traverse penalty) or grazed by an obstacle/base edge,
  // gently probe small radial/angular offsets (<= 1.2") around the marker biased toward the mover
  // so players land cleanly inside the Objective's control zone!
  const nearbyObjective = killzone.objectives.find(
    (obj) => distPoints(rawDestX, rawDestY, obj.x, obj.y) <= 1.2
  );
  if (nearbyObjective) {
    const approachAng = Math.atan2(mover.y - nearbyObjective.y, mover.x - nearbyObjective.x);
    const probeRadii = [0.35, 0.7, 1.0, 1.2];
    const probeAngOffsets = [0, 0.38, -0.38, 0.82, -0.82, 1.3, -1.3, 1.95, -1.95, Math.PI];
    for (const rad of probeRadii) {
      for (const angOff of probeAngOffsets) {
        const px = nearbyObjective.x + Math.cos(approachAng + angOff) * rad;
        const py = nearbyObjective.y + Math.sin(approachAng + angOff) * rad;
        for (const fl of tryFloors) {
          const objRes = computeFreeMovePreview(
            mover,
            px,
            py,
            mode,
            killzone,
            allOperatives,
            zoneTokens,
            extraMoveInches,
            teamEquipment,
            fl,
            ignoreInjuredPenalty
          );
          if (objRes.valid && objRes.contestedObjectives.includes(nearbyObjective.id)) {
            return { ...objRes, autoClamped: true };
          }
        }
      }
    }
  }

  const pushed = pushPointOutOfObstaclesAndBubbles(
    rawDestX,
    rawDestY,
    mover,
    killzone,
    allOperatives,
    effectiveFloor
  );

  // If radial obstacle/bubble push-out already landed on a valid in-range spot, return it directly!
  if (Math.hypot(pushed.x - rawDestX, pushed.y - rawDestY) > 0.02) {
    for (const fl of tryFloors) {
      const pushedRes = computeFreeMovePreview(
        mover,
        pushed.x,
        pushed.y,
        mode,
        killzone,
        allOperatives,
        zoneTokens,
        extraMoveInches,
        teamEquipment,
        fl,
        ignoreInjuredPenalty
      );
      if (pushedRes.valid) {
        return { ...pushedRes, autoClamped: true };
      }
    }
  }

  const angleTiers: number[][] = [
    [0],
    [0.21, -0.21], // ±12 deg
    [0.42, -0.42], // ±24 deg
    [0.68, -0.68], // ±39 deg
  ];

  const candidateTargets = [
    { x: pushed.x, y: pushed.y },
    { x: rawDestX, y: rawDestY },
  ];

  for (const tgt of candidateTargets) {
    const dx = tgt.x - mover.x;
    const dy = tgt.y - mover.y;
    const rawLen = Math.hypot(dx, dy);
    if (rawLen < 0.08) continue;
    const baseAngle = Math.atan2(dy, dx);
    const maxRay = Math.min(rawLen, direct.maxInches + 0.15);

    for (const tier of angleTiers) {
      let tierBest: { res: MovePreview; dist: number } | null = null;

      for (const deltaAng of tier) {
        const ang = baseAngle + deltaAng;
        const ux = Math.cos(ang);
        const uy = Math.sin(ang);

        for (const fl of tryFloors) {
          let bestLocal: MovePreview | null = null;
          let bestDist = 0;

          // Check outer boundary first; if invalid, scan descending from maxRay so intermediate
          // traversable light cover or friendly bases never trap binary search short of valid spots!
          const edgeRes = computeFreeMovePreview(
            mover,
            mover.x + ux * maxRay,
            mover.y + uy * maxRay,
            mode,
            killzone,
            allOperatives,
            zoneTokens,
            extraMoveInches,
            teamEquipment,
            fl,
            ignoreInjuredPenalty
          );
          if (edgeRes.valid) {
            bestLocal = edgeRes;
            bestDist = maxRay;
          } else {
            const stepSize = Math.max(0.22, maxRay / 16);
            let prevInvalid = maxRay;
            let foundValidD = 0;

            for (let d = maxRay - stepSize; d >= 0.35; d -= stepSize) {
              const probe = computeFreeMovePreview(
                mover,
                mover.x + ux * d,
                mover.y + uy * d,
                mode,
                killzone,
                allOperatives,
                zoneTokens,
                extraMoveInches,
                teamEquipment,
                fl,
                ignoreInjuredPenalty
              );
              if (probe.valid) {
                bestLocal = probe;
                bestDist = d;
                foundValidD = d;
                break;
              }
              prevInvalid = d;
            }

            // Locally refine [foundValidD, prevInvalid] with 5 binary-search steps
            if (bestLocal && foundValidD > 0) {
              let lo = foundValidD;
              let hi = prevInvalid;
              for (let step = 0; step < 5; step++) {
                const mid = (lo + hi) * 0.5;
                const probe = computeFreeMovePreview(
                  mover,
                  mover.x + ux * mid,
                  mover.y + uy * mid,
                  mode,
                  killzone,
                  allOperatives,
                  zoneTokens,
                  extraMoveInches,
                  teamEquipment,
                  fl,
                  ignoreInjuredPenalty
                );
                if (probe.valid) {
                  bestLocal = probe;
                  bestDist = mid;
                  lo = mid;
                } else {
                  hi = mid;
                }
              }
            }
          }

          if (bestLocal && (!tierBest || bestDist > tierBest.dist)) {
            tierBest = { res: bestLocal, dist: bestDist };
          }
        }
      }

      if (tierBest && tierBest.dist >= 0.35) {
        return { ...tierBest.res, autoClamped: true };
      }
    }
  }

  return direct;
}

export function checkCoverBetween(
  shooterX: number,
  shooterY: number,
  target: OperativeInstance,
  killzone: KillzoneMap
): { inCover: boolean; coverType: 'none' | 'light' | 'heavy' } {
  const cDist = distPoints(shooterX, shooterY, target.x, target.y);
  const shooterEdgeToTarget = Math.max(
    0,
    cDist - getBaseRadiusInches(target.template.baseSize) - 0.6
  );
  if (shooterEdgeToTarget <= 2.0) {
    return { inCover: false, coverType: 'none' };
  }

  const targetR = getBaseRadiusInches(target.template.baseSize);
  let bestCover: 'none' | 'light' | 'heavy' = 'none';

  for (const t of killzone.terrains) {
    if (t.trait !== 'light' && t.trait !== 'heavy' && t.trait !== 'vantage') continue;
    const dTargetToTerrain =
      pointToRectDist(target.x, target.y, t.x, t.y, t.width, t.height) - targetR;
    if (dTargetToTerrain <= 1.05) {
      if (t.trait === 'vantage') {
        const targetOnThisVantage = isPointInsideRect(target.x, target.y, t.x, t.y, t.width, t.height);
        const shooterOnThisVantage = isPointInsideRect(shooterX, shooterY, t.x, t.y, t.width, t.height);
        if (targetOnThisVantage && !shooterOnThisVantage) {
          if (t.visualStyle === 'bunker') {
            bestCover = 'heavy';
          } else if (bestCover === 'none') {
            bestCover = 'light';
          }
        }
        continue;
      }

      const hit = segmentIntersectsRect(
        shooterX,
        shooterY,
        target.x,
        target.y,
        t.x - 0.15,
        t.y - 0.15,
        t.width + 0.3,
        t.height + 0.3
      );
      if (hit.hits) {
        if (t.trait === 'heavy') {
          bestCover = 'heavy';
        } else if (bestCover === 'none') {
          bestCover = 'light';
        }
      }
    }
  }

  return { inCover: bestCover !== 'none', coverType: bestCover };
}

export function isPointInBunker(x: number, y: number, killzone: KillzoneMap): boolean {
  return killzone.terrains.some(
    (t) =>
      t.visualStyle === 'bunker' &&
      isPointInsideRect(x, y, t.x, t.y, t.width, t.height)
  );
}

export function evaluateShootingTarget(
  shooter: OperativeInstance,
  target: OperativeInstance,
  weapon: WeaponProfile,
  killzone: KillzoneMap,
  allOperatives: OperativeInstance[],
  zoneTokens: BattlefieldZoneToken[],
  options?: {
    ignoreConcealCoverRestriction?: boolean;
    ignoreHeavyMoveLimit?: boolean;
    ignoreCounteractRepeatLock?: boolean;
    blastOrigin?: { x: number; y: number };
  }
): TargetingPreview {
  const originX = options?.blastOrigin ? options.blastOrigin.x : shooter.x;
  const originY = options?.blastOrigin ? options.blastOrigin.y : shooter.y;
  const distanceInches = Math.round(edgeDistance(shooter, target) * 10) / 10;

  if (
    !options?.ignoreCounteractRepeatLock &&
    !options?.blastOrigin &&
    shooter.isCounteracting &&
    (shooter.actionsPerformedThisTurn ?? []).includes('shoot')
  ) {
    return {
      valid: false,
      distanceInches,
      inCover: false,
      coverType: 'none',
      obscured: false,
      vantageBonus: false,
      vantageBreaksConceal: false,
      blockedReason: '桌面规则：【反制行动 Counteract】不可重复执行本回合激活已执行过的【射击】行动！',
      coachTip: '💡 反制行动必须选择本回合未执行过的 1AP 行动（如 2" 移动、近战或任务交互）。',
    };
  }

  if (shooter.order === 'conceal' && !weapon.rules.includes('silent')) {
    return {
      valid: false,
      distanceInches,
      inCover: false,
      coverType: 'none',
      obscured: false,
      vantageBonus: false,
      vantageBreaksConceal: false,
      blockedReason: '射手处于【隐蔽】状态（仅「静默 Silent」武器可在隐蔽下开火）',
      coachTip: '💡 点击右下命令按钮切换为【交战 Engage】即可开火！',
    };
  }

  const heavyBlocked = isHeavyWeaponBlockedByMove(
    shooter,
    weapon,
    Boolean(options?.ignoreHeavyMoveLimit)
  );
  if (heavyBlocked.blocked) {
    return {
      valid: false,
      distanceInches,
      inCover: false,
      coverType: 'none',
      obscured: false,
      vantageBonus: false,
      vantageBreaksConceal: false,
      blockedReason: heavyBlocked.reason,
      coachTip: heavyBlocked.coachTip ?? '💡 重型武器与禁止移动不可同激活共用。',
    };
  }

  if (getEnemiesInControlRange(shooter, allOperatives).length > 0) {
    return {
      valid: false,
      distanceInches,
      inCover: false,
      coverType: 'none',
      obscured: false,
      vantageBonus: false,
      vantageBreaksConceal: false,
      blockedReason: '射手处于敌军 1" 近战控制范围内，不可执行远程射击',
      coachTip: '💡 被近战锁定时请使用【近战】拼刀或消耗 2AP【撤退 Fall Back】！',
    };
  }

  const alliesEngagingTarget = allOperatives.filter(
    (op) =>
      op.hp > 0 &&
      !op.inReserve &&
      op.side === shooter.side &&
      op.uid !== shooter.uid &&
      areOperativesOnSameFloor(op, target) &&
      edgeDistance(op, target) <= 1.05
  );
  if (alliesEngagingTarget.length > 0) {
    return {
      valid: false,
      distanceInches,
      inCover: false,
      coverType: 'none',
      obscured: false,
      vantageBonus: false,
      vantageBreaksConceal: false,
      blockedReason: '目标正与我方友军处于 1" 贴身肉搏中，不可朝其开枪以免误伤！',
      coachTip: '💡 桌面规则：不能射击正被友军 1" 控制范围锁定的敌人。',
    };
  }

  if (!options?.ignoreConcealCoverRestriction && weapon.range !== undefined && distanceInches > weapon.range + 0.05) {
    return {
      valid: false,
      distanceInches,
      inCover: false,
      coverType: 'none',
      obscured: false,
      vantageBonus: false,
      vantageBreaksConceal: false,
      blockedReason: `超出武器射程 (${distanceInches}" > ${weapon.range}")`,
      coachTip: `💡【${weapon.name}】最大射程为 ${weapon.range}"，请先向前移动拉近距离。`,
    };
  }

  for (const t of killzone.terrains) {
    if (t.trait === 'wall' || (t.trait === 'door' && !t.isOpen)) {
      const hit = segmentIntersectsRect(
        originX,
        originY,
        target.x,
        target.y,
        t.x,
        t.y,
        t.width,
        t.height
      );
      if (hit.hits) {
        return {
          valid: false,
          distanceInches,
          inCover: false,
          coverType: 'none',
          obscured: false,
          vantageBonus: false,
          vantageBreaksConceal: false,
          blockedReason:
            t.trait === 'door'
              ? `视线被关闭的【${t.name}】阻挡`
              : `视线被实心【${t.name}】彻底隔绝`,
          coachTip:
            t.trait === 'door'
              ? '💡 靠近舱门 1" 内消耗 1AP 打开舱门即可打通走廊射界！'
              : '💡 实心舱壁完全阻挡真实视线 (Visibility)。',
        };
      }
    }
  }

  if (shooter.inReserve || target.inReserve) {
    return {
      valid: false,
      distanceInches,
      inCover: false,
      coverType: 'none',
      obscured: false,
      vantageBonus: false,
      vantageBreaksConceal: false,
      blockedReason: '单位尚在【预备队 / 灵体裂隙】中，未显现落场前无法射击或被锁定',
      coachTip: '💡 咒缚军团预备队需先通过【显现降临】落场后方可参与交火。',
    };
  }

  const shooterOnVantage = !options?.blastOrigin && isOperativeOnVantage(shooter, killzone);
  const targetOnVantage = isOperativeOnVantage(target, killzone);
  const vantageAdvantage = shooterOnVantage && !targetOnVantage;

  let { inCover, coverType } = checkCoverBetween(originX, originY, target, killzone);

  // Authentic Kill Team: Armageddon Ammo Runt rule:
  // A friendly Nobz Mob Grot on Conceal in cover CANNOT be selected as a valid target (>2"),
  // taking precedence over Seek, Omnispex, and Vantage terrain!
  const isGrot =
    target.template.templateId === 'nob_bomb_grot' ||
    target.template.templateId === 'nob_gun_grot' ||
    target.template.templateId === 'nob_knife_grot';
  if (
    !options?.ignoreConcealCoverRestriction &&
    isGrot &&
    target.order === 'conceal' &&
    inCover &&
    distanceInches > 2.05
  ) {
    return {
      valid: false,
      distanceInches,
      inCover: true,
      coverType,
      obscured: false,
      vantageBonus: false,
      vantageBreaksConceal: false,
      blockedReason:
        '【弹药屁精 Ammo Runt】处于隐蔽+掩体中：无视高台俯射、探寻与扫描（仅 2" 内或近战可攻击）！',
      coachTip: '💡 哈米吉多顿新规：矮小的屁精贴掩体隐蔽时极度安全，须逼近至 2" 内或冲锋抓捕！',
    };
  }

  if (target.omnispexScanned && coverType === 'light') {
    inCover = false;
    coverType = 'none';
  }

  const seekLight = weapon.rules.includes('seek_light');
  let vantageBreaksConceal = false;
  let vantageRevealedConceal = false;

  if (!options?.ignoreConcealCoverRestriction && target.order === 'conceal' && inCover) {
    if (coverType === 'light' && (vantageAdvantage || seekLight)) {
      vantageBreaksConceal = true;
      // KT3E Vantage vs Seek Light distinction: Vantage grants defender 1 Crit OR 2 Normal cover saves!
      vantageRevealedConceal = vantageAdvantage && !seekLight;
    } else {
      return {
        valid: false,
        distanceInches,
        inCover,
        coverType,
        obscured: false,
        vantageBonus: false,
        vantageBreaksConceal: false,
        blockedReason:
          coverType === 'heavy'
            ? '目标处于【隐蔽】且贴近【重掩体/碉堡】——即使制高点也无法锁定！'
            : '目标处于【隐蔽】且贴近【轻掩体】——受掩体保护不可成为射击目标！',
        coachTip:
          coverType === 'light'
            ? '💡 破隐三招：① 登上二层【制高点】俯射 ② 突进至目标 2" 内无视掩体 ③ 直接【冲锋】近战！'
            : '💡 重掩体/加固碉堡+隐蔽是桌面最强铁壁！唯有绕侧翼避开掩体线、突入 2" 内或直接近战冲锋。',
      };
    }
  }

  // Obscuring (KT3E: Heavy >1" from both origin & target, Steam Vent, Smoke Grenade Token, Stealth Field, Storm Shroud)
  let obscured = false;
  const originDistToTarget = options?.blastOrigin
    ? Math.max(0, distPoints(originX, originY, target.x, target.y) - getBaseRadiusInches(target.template.baseSize))
    : distanceInches;
  if (!target.omnispexScanned) {
    if (
      (target.obscuredBuff || target.template.passives.some((p) => p.id === 'stealth_field')) &&
      originDistToTarget > 3.0
    ) {
      obscured = true;
    }

    if (
      (target.template.sprite.startsWith('sw_') ||
        target.template.sprite === 'fenrisian_wolf') &&
      isPointInStorm(target.x, target.y, target.side, zoneTokens) &&
      originDistToTarget > 2.5
    ) {
      obscured = true;
    }

    if (
      target.template.sprite.startsWith('pm_') &&
      isPointInContagion(target.x, target.y, zoneTokens, target.side) &&
      originDistToTarget > 2.5
    ) {
      obscured = true;
    }

    // Smoke Grenade Token obscuring!
    for (const z of zoneTokens) {
      if (z.type === 'smoke') {
        const dSeg = segmentToPointDist(originX, originY, target.x, target.y, z.x, z.y);
        if (dSeg <= z.radius) {
          obscured = true;
        }
      }
    }

    for (const t of killzone.terrains) {
      if (t.trait === 'obscuring') {
        if (
          segmentIntersectsRect(
            originX,
            originY,
            target.x,
            target.y,
            t.x,
            t.y,
            t.width,
            t.height
          ).hits
        ) {
          obscured = true;
        }
      } else if (t.trait === 'heavy') {
        if (
          segmentIntersectsRect(
            originX,
            originY,
            target.x,
            target.y,
            t.x,
            t.y,
            t.width,
            t.height
          ).hits
        ) {
          const dOrigin = options?.blastOrigin
            ? pointToRectDist(originX, originY, t.x, t.y, t.width, t.height)
            : pointToRectDist(shooter.x, shooter.y, t.x, t.y, t.width, t.height) -
              getBaseRadiusInches(shooter.template.baseSize);
          const dTarget =
            pointToRectDist(target.x, target.y, t.x, t.y, t.width, t.height) -
            getBaseRadiusInches(target.template.baseSize);
          if (dOrigin > 1.0 && dTarget > 1.0) {
            obscured = true;
          }
        }
      }
    }
  }

  if (target.markerlights >= 2 || weapon.rules.includes('saturate')) {
    inCover = false;
    vantageRevealedConceal = false;
  }

  const vantageBonus = vantageAdvantage && target.order === 'engage';

  const tips: string[] = [];
  if (vantageRevealedConceal) {
    tips.push('🏔️ 制高点破隐：可锁定目标（对手掩体防骰升格为 1 暴击或 2 普通）');
  } else if (vantageBreaksConceal) {
    tips.push('👁️ 探寻轻掩体破隐！');
  }
  if (vantageBonus) tips.push('🏔️ 制高点俯射：自动获得「精准 1」(保底1命中)！');
  if (inCover && !vantageRevealedConceal) {
    tips.push(`🛡️ 目标享【${coverType === 'heavy' ? '重' : '轻'}掩体】：保底自动成功 1 颗防骰`);
  }
  if (obscured) tips.push('🌫️ 视线受【遮蔽】：攻击无法暴击且丢弃 1 颗命中骰');
  if (target.markerlights > 0) tips.push(`🎯 标记光束 (${target.markerlights}层) 加成生效`);
  if (tips.length === 0) tips.push('✅ 无遮挡清晰射界，全火力倾泻！');

  const bunkerProtected =
    isPointInBunker(target.x, target.y, killzone) &&
    (target.elevation ?? 1) === 1 &&
    !isPointInBunker(shooter.x, shooter.y, killzone);
  if (bunkerProtected) {
    tips.push('🏰 加固碉堡 1F 射孔：抵消敌方 1 点穿甲');
  }

  return {
    valid: true,
    distanceInches,
    inCover,
    coverType,
    obscured,
    vantageBonus,
    vantageBreaksConceal,
    vantageRevealedConceal,
    bunkerProtected,
    coachTip: tips.join(' · '),
  };
}

export function getEffectiveAplForControl(op: OperativeInstance): number {
  if (op.hp <= 0 || op.inReserve) return 0;
  const iconBonus = op.template.passives.some(
    (p) => p.id === 'icon_of_contagion' || p.id === 'lotd_icon_bearer'
  )
    ? 1
    : 0;
  return Math.max(0, op.template.apl + op.aplModifier + iconBonus);
}

export function getObjectiveControlInfo(
  obj: ObjectiveMarker,
  operatives: OperativeInstance[],
  critOpId: string
): {
  playerApl: number;
  enemyApl: number;
  controlledBy: TeamSide | null;
} {
  let playerApl = 0;
  let enemyApl = 0;

  for (const op of operatives) {
    if (op.hp <= 0 || op.elevation === 2) continue;
    const d = distPoints(op.x, op.y, obj.x, obj.y) - getBaseRadiusInches(op.template.baseSize);
    if (d <= 1.55) {
      if (op.side === 'player') playerApl += getEffectiveAplForControl(op);
      else enemyApl += getEffectiveAplForControl(op);
    }
  }

  let controlledBy: TeamSide | null = null;
  if (playerApl > enemyApl) controlledBy = 'player';
  else if (enemyApl > playerApl) controlledBy = 'enemy';
  else if (critOpId === 'secure' && obj.securedBy) controlledBy = obj.securedBy;

  return { playerApl, enemyApl, controlledBy };
}

export function getNearbyClosedOrOpenDoor(
  op: OperativeInstance,
  killzone: KillzoneMap
): TerrainFeature | null {
  const r = getBaseRadiusInches(op.template.baseSize);
  for (const t of killzone.terrains) {
    if (t.trait === 'door') {
      const d = pointToRectDist(op.x, op.y, t.x, t.y, t.width, t.height) - r;
      if (d <= 1.25) return t;
    }
  }
  return null;
}
