import React, { useEffect, useRef, useState } from 'react';
import type { RolledDie } from '../types/game';
import { DEFAULT_VFX_ID, resolveDiceSkinClass } from '../data/cosmetics';

// Classic D6 pip positions in a 3x3 grid (indices 0..8)
const PIP_PATTERNS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export interface PixelD6FaceProps {
  value?: number; // 1..6; if undefined, renders '?' unrolled slot
  variant:
    | 'unrolled'
    | 'crit'
    | 'normal'
    | 'cover'
    | 'fail'
    | 'discarded'
    | 'pierced'
    | 'blue'
    | 'red';
  isTumbling?: boolean;
  isRerolledResult?: boolean;
  label?: string;
  canReroll?: boolean;
  diceSkinClass?: string;
  diceSkinId?: string;
  onClick?: () => void;
}

export const PixelD6Cube: React.FC<PixelD6FaceProps> = ({
  value,
  variant,
  isTumbling = false,
  isRerolledResult = false,
  label,
  canReroll = false,
  diceSkinClass,
  diceSkinId = DEFAULT_VFX_ID,
  onClick,
}) => {
  const [scrambleVal, setScrambleVal] = useState<number>(() => ((value ?? 3) % 6) + 1);
  const resolvedSkinClass = resolveDiceSkinClass(diceSkinClass, diceSkinId);

  useEffect(() => {
    if (!isTumbling) return;
    const iv = globalThis.setInterval(() => {
      setScrambleVal((prev) => ((prev + Math.floor(Math.random() * 5)) % 6) + 1);
    }, 50);
    return () => globalThis.clearInterval(iv);
  }, [isTumbling]);

  const shownValue = isTumbling ? scrambleVal : value;
  const pips = shownValue && PIP_PATTERNS[shownValue] ? PIP_PATTERNS[shownValue] : null;
  const showRerollRing = isRerolledResult && !isTumbling;

  return (
    <button
      type="button"
      className={`px-d6-wrap ${resolvedSkinClass} variant-${
        isTumbling ? 'tumbling' : variant
      } ${canReroll && !isTumbling ? 'reroll-ready' : ''}${
        showRerollRing ? ' is-rerolled-result' : ''
      }`}
      disabled={!canReroll || isTumbling}
      onClick={canReroll && !isTumbling ? onClick : undefined}
      title={
        canReroll && !isTumbling
          ? '点击重投这颗失败骰！'
          : showRerollRing
          ? '已重投骰面结果'
          : undefined
      }
    >
      <div
        className={`px-d6-cube ${resolvedSkinClass} ${
          isTumbling ? 'anim-tumble' : 'anim-land'
        }${showRerollRing ? ' is-rerolled-result' : ''}`}
      >
        {variant === 'cover' && !isTumbling ? (
          <span className="px-d6-special-icon">🛡️</span>
        ) : variant === 'pierced' ? (
          <span className="px-d6-special-icon">✕</span>
        ) : variant === 'unrolled' && !isTumbling ? (
          <span className="px-d6-question">?</span>
        ) : pips ? (
          <div className="px-pip-grid">
            {Array.from({ length: 9 }).map((_, idx) => (
              <span
                key={idx}
                className={`px-pip-cell ${pips.includes(idx) ? 'dot' : ''}`}
              />
            ))}
          </div>
        ) : (
          <span className="px-d6-question">{shownValue ?? '?'}</span>
        )}
      </div>

      {label && (
        <span className="px-d6-caption">
          {isTumbling ? '投掷中...' : label}
        </span>
      )}
    </button>
  );
};

export interface AnimatedDiceRowProps {
  dice: RolledDie[];
  expectedCount?: number;
  autoCoverCount?: number;
  piercedCount?: number;
  rollTriggerKey: string | number;
  canRerollFail?: boolean;
  diceSkinClass?: string;
  diceSkinId?: string;
  onRerollDie?: (dieId: string) => void;
  onRerollAnimationStateChange?: (isRerolling: boolean) => void;
  onAnimationComplete?: () => void;
}

export const AnimatedDiceRow: React.FC<AnimatedDiceRowProps> = ({
  dice,
  expectedCount = 0,
  autoCoverCount = 0,
  piercedCount = 0,
  rollTriggerKey,
  canRerollFail = false,
  diceSkinClass,
  diceSkinId = DEFAULT_VFX_ID,
  onRerollDie,
  onRerollAnimationStateChange,
  onAnimationComplete,
}) => {
  const [landedCount, setLandedCount] = useState<number>(0);
  const [rerollingDieId, setRerollingDieId] = useState<string | null>(null);
  const rerollTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const onRerollStateChangeRef = useRef(onRerollAnimationStateChange);
  const resolvedSkinClass = resolveDiceSkinClass(diceSkinClass, diceSkinId);

  useEffect(() => {
    onRerollStateChangeRef.current = onRerollAnimationStateChange;
  }, [onRerollAnimationStateChange]);

  useEffect(() => {
    return () => {
      if (rerollTimerRef.current !== null) {
        globalThis.clearTimeout(rerollTimerRef.current);
        rerollTimerRef.current = null;
        onRerollStateChangeRef.current?.(false);
      }
    };
  }, []);

  useEffect(() => {
    if (dice.length === 0) return;
    const timers: Array<ReturnType<typeof globalThis.setTimeout>> = [];
    dice.forEach((d, idx) => {
      // Auto-cover dice are already locked on the board immediately
      const delay =
        d.status === 'auto_cover' || d.status === 'auto_cover_crit'
          ? 40
          : 420 + idx * 105;
      const t = globalThis.setTimeout(() => {
        setLandedCount((prev) => Math.max(prev, idx + 1));
        if (idx === dice.length - 1 && onAnimationComplete) {
          onAnimationComplete();
        }
      }, delay);
      timers.push(t);
    });
    return () => timers.forEach((t) => globalThis.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rollTriggerKey]);

  const handleSingleReroll = (dieId: string) => {
    if (!onRerollDie) return;
    if (rerollTimerRef.current !== null) {
      globalThis.clearTimeout(rerollTimerRef.current);
      rerollTimerRef.current = null;
    }
    setRerollingDieId(dieId);
    onRerollStateChangeRef.current?.(true);
    onRerollDie(dieId);
    rerollTimerRef.current = globalThis.setTimeout(() => {
      rerollTimerRef.current = null;
      setRerollingDieId(null);
      onRerollStateChangeRef.current?.(false);
    }, 480);
  };

  // Unrolled Preview Slots before rolling!
  if (dice.length === 0) {
    return (
      <div className={`px-dice-tray-row ${resolvedSkinClass}`}>
        {Array.from({ length: expectedCount }).map((_, idx) => {
          const isLockedCover = idx < autoCoverCount;
          return (
            <PixelD6Cube
              key={`slot_${idx}`}
              variant={isLockedCover ? 'cover' : 'unrolled'}
              label={isLockedCover ? '掩体保底' : `待投 #${idx + 1}`}
              diceSkinClass={resolvedSkinClass}
              diceSkinId={diceSkinId}
            />
          );
        })}
        {Array.from({ length: piercedCount }).map((_, idx) => (
          <PixelD6Cube
            key={`pierce_${idx}`}
            variant="pierced"
            label="穿甲扣除"
            diceSkinClass={resolvedSkinClass}
            diceSkinId={diceSkinId}
          />
        ))}
      </div>
    );
  }

  return (
    <div className={`px-dice-tray-row ${resolvedSkinClass}`}>
      {dice.map((d, idx) => {
        const isStillTumbling =
          (idx >= landedCount &&
            d.status !== 'auto_cover' &&
            d.status !== 'auto_cover_crit') ||
          rerollingDieId === d.id;

        const variant =
          d.status === 'crit'
            ? 'crit'
            : d.status === 'auto_cover_crit'
            ? 'crit'
            : d.status === 'auto_cover'
            ? 'cover'
            : d.status === 'normal'
            ? 'normal'
            : d.status === 'discarded'
            ? 'discarded'
            : 'fail';

        const isRerolledResult = Boolean(d.rerolled) && !isStillTumbling;

        const caption = d.rerolled
          ? d.status === 'crit'
            ? `重投💥${d.value}`
            : d.status === 'normal'
            ? `重投✓${d.value}`
            : d.status === 'discarded'
            ? `重投${d.value}弃`
            : `重投✗${d.value}`
          : d.status === 'crit'
          ? `💥${d.value} 暴击`
          : d.status === 'auto_cover_crit'
          ? '🛡️暴击掩体'
          : d.status === 'auto_cover'
          ? '🛡️掩体保底'
          : d.status === 'normal'
          ? `✓${d.value} 成功`
          : d.status === 'discarded'
          ? `${d.value} 遮蔽弃`
          : canRerollFail
          ? `${d.value} 点此重投`
          : `${d.value} 未中`;

        return (
          <PixelD6Cube
            key={d.id}
            value={d.value}
            variant={variant}
            isTumbling={isStillTumbling}
            isRerolledResult={isRerolledResult}
            label={caption}
            canReroll={canRerollFail && d.status === 'fail' && !isStillTumbling}
            diceSkinClass={resolvedSkinClass}
            diceSkinId={diceSkinId}
            onClick={() => handleSingleReroll(d.id)}
          />
        );
      })}
      {Array.from({ length: piercedCount }).map((_, idx) => (
        <PixelD6Cube
          key={`pierce_end_${idx}`}
          variant="pierced"
          label="穿甲扣除"
          diceSkinClass={resolvedSkinClass}
          diceSkinId={diceSkinId}
        />
      ))}
    </div>
  );
};

export const PixelDiceTray = AnimatedDiceRow;
